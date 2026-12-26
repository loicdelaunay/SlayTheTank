import { z } from 'zod';
import { LIMITS, SIGNALS, type ClientMsg } from '../protocol.ts';
import { MAX_DIFFICULTY, TANK_IDS } from './engine.ts';

const id = z.string().min(1).max(80);
const index = z.number().int().min(0).max(200);
export const tank = z.enum(TANK_IDS);
export const visibility = z.enum(['private', 'public']);
export const difficulty = z.number().int().min(0).max(MAX_DIFFICULTY);
export const maxPlayers = z.number().int().min(1).max(LIMITS.maxPlayers);
export const lobbyCode = z.string().trim().toUpperCase().regex(/^[2-9A-Z]{6}$/);

const action = z.discriminatedUnion('t', [
  z.object({ t: z.literal('vote'), node: id }),
  z.object({ t: z.literal('play'), card: id, target: id.optional() }),
  z.object({ t: z.literal('potion'), slot: index, target: id.optional() }),
  z.object({ t: z.literal('tossPotion'), slot: index }),
  z.object({ t: z.literal('stance'), is: z.enum(['face', 'mobile']) }),
  z.object({ t: z.literal('ready'), on: z.boolean() }),
  z.object({ t: z.literal('choose'), id, uids: z.array(id).max(200) }),
  z.object({ t: z.literal('takeReward'), index, pick: index.optional() }),
  z.object({ t: z.literal('buy'), index }),
  z.object({ t: z.literal('rest'), option: z.enum(['repair', 'paint', 'scavenge']) }),
  z.object({ t: z.literal('event'), option: index }),
  z.object({ t: z.literal('continue') }),
]);

const lobby = z.discriminatedUnion('op', [
  z.object({ m: z.literal('lobby'), op: z.literal('tank'), tank }),
  z.object({ m: z.literal('lobby'), op: z.literal('ready'), on: z.boolean() }),
  z.object({
    m: z.literal('lobby'), op: z.literal('config'),
    difficulty: difficulty.optional(), visibility: visibility.optional(), maxPlayers: maxPlayers.optional(),
  }),
  z.object({ m: z.literal('lobby'), op: z.literal('kick'), player: id }),
  z.object({ m: z.literal('lobby'), op: z.literal('start') }),
  z.object({ m: z.literal('lobby'), op: z.literal('leave') }),
  z.object({ m: z.literal('lobby'), op: z.literal('again') }),
]);

const seq = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const spot = z.number().int().min(-9999).max(9999);

const message = z.union([
  z.object({ m: z.literal('act'), seq, action }),
  lobby,
  z.object({ m: z.literal('attach'), code: lobbyCode }),
  z.object({ m: z.literal('voteAway'), target: id }),
  z.object({ m: z.literal('signal'), id: z.enum(SIGNALS), target: id.optional() }),
  z.object({ m: z.literal('hover'), card: id.nullable(), target: id.nullable() }),
  z.object({
    m: z.literal('cursor'),
    at: z.object({ on: z.string().max(90).regex(/^(stage|[epno]:[\w:-]+)$/), x: spot, y: spot, card: id.optional() }).nullable(),
  }),
  z.object({ m: z.literal('sync') }),
  z.object({ m: z.literal('ping') }),
]);

const refused = z.object({ m: z.literal('act'), seq });

/** Message reçu, validé. `badSeq` : action malformée dont on connaît le numéro, à rejeter nommément. */
export function parseMessage(raw: string): { msg: ClientMsg } | { msg: null; badSeq?: number } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { msg: null };
  }
  const ok = message.safeParse(json);
  if (ok.success) return { msg: ok.data };
  const act = refused.safeParse(json);
  return act.success ? { msg: null, badSeq: act.data.seq } : { msg: null };
}
