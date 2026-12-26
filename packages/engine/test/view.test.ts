/** Ce que voit un joueur ne doit rien trahir : ni la graine, ni les flux aléatoires, ni l'ordre de la pioche. */
import { describe, expect, it } from 'vitest';
import type { CardInst, GameEvent, PendingChoice, RunState } from '../src/types.ts';
import { startCombat } from '../src/combat.ts';
import { ENCOUNTERS } from '../src/registry.ts';
import { createRun } from '../src/run.ts';
import { HIDDEN_CARD, viewFor } from '../src/view.ts';

const SEED = 'graine-tres-secrete-42';
function fighting(): RunState {
  const { state } = createRun({ seed: SEED, difficulty: 3, players: [{ id: 'ana', name: 'Ana', tank: 'casemate' }, { id: 'bob', name: 'Bob', tank: 'rempart' }] });
  const events: GameEvent[] = [];
  startCombat(state, Object.values(ENCOUNTERS).find((e) => e.kind === 'normal')!.id, 'combat', events);
  return state;
}
const seat = (s: RunState, id: string): NonNullable<RunState['combat']>['players'][number] => s.combat!.players.find((p) => p.playerId === id)!;
const keysOf = (v: unknown): Set<string> => {
  const out = new Set<string>();
  JSON.stringify(v, (k, x: unknown) => { out.add(k); return x; });
  return out;
};
const pending = (options: CardInst[], from?: PendingChoice['from']): PendingChoice => ({
  id: 'q1', kind: from ? 'pile' : 'hand', action: from ? 'take' : 'exhaust', ...(from ? { from } : {}), options, min: 1, max: 1, resume: { stack: ['secret-interne'] },
});

describe('viewFor', () => {
  it('ne contient ni graine, ni flux, ni réserve d\'artefacts, ni suite d\'effets', () => {
    const s = fighting();
    s.players[0]!.pending = pending(seat(s, 'ana').hand);
    const view = viewFor(s, 'ana');
    const text = JSON.stringify(view);
    expect(text).not.toContain(SEED);
    expect(text).not.toContain('secret-interne');
    for (const key of ['seed', 'rng', 'relicPool', 'resume']) expect(keysOf(view), key).not.toContain(key);
    expect(view.you).toBe('ana');
    // Toutes les valeurs des flux aléatoires sont absentes, même recopiées ailleurs.
    for (const value of Object.values(s.rng).filter((n) => n > 1e6)) expect(text).not.toContain(String(value));
  });

  it('est identique quels que soient les secrets : pioche mélangée, graine, flux et réserve', () => {
    const s = fighting();
    s.players[0]!.pending = pending([...seat(s, 'ana').draw].slice(0, 5), 'draw');
    const other = structuredClone(s);
    other.seed = 'autre';
    other.rng = { shot: 1, shuffle: 2 };
    for (const pool of other.relicPool) pool.reverse();
    for (const p of other.combat!.players) p.draw.reverse();
    other.players[0]!.pending!.options.reverse();
    for (const id of ['ana', 'bob']) expect(JSON.stringify(viewFor(other, id))).toBe(JSON.stringify(viewFor(s, id)));
  });

  it('trie sa pioche sans perdre de carte', () => {
    const s = fighting();
    const { draw } = viewFor(s, 'ana').combat!.players[0]!;
    const real = seat(s, 'ana').draw;
    expect(draw.map((c) => c.uid).sort()).toEqual(real.map((c) => c.uid).sort());
    expect(draw.map((c) => c.id)).toEqual(real.map((c) => c.id).sort());
  });

  it('ne laisse pas retrouver la main d\'un allié : ni par les uid, ni par soustraction avec son paquet', () => {
    const s = fighting();
    const bob = seat(s, 'bob');
    bob.hookState[`card:${bob.hand[0]!.uid}:0`] = { total: 1, turn: 1, combat: 1 };
    const view = viewFor(s, 'ana');
    const seen = view.combat!.players[1]!;
    const deck = view.players[1]!.deck.map((c) => c.uid);
    expect([seen.hand.length, seen.draw.length]).toEqual([bob.hand.length, bob.draw.length]);
    for (const c of [...seen.hand, ...seen.draw]) { expect(deck).not.toContain(c.uid); expect(c.id).toBe(HIDDEN_CARD); }
    expect(new Set(seen.hand.map((c) => c.uid)).size).toBe(seen.hand.length);
    expect(Object.keys(seen.hookState).filter((k) => k.startsWith('card:'))).toEqual([]);
    // Deux mains différentes tirées du même paquet donnent exactement la même vue.
    const other = structuredClone(s);
    const twin = seat(other, 'bob');
    [twin.hand[0], twin.draw[0]] = [twin.draw[0]!, twin.hand[0]!];
    expect(JSON.stringify(viewFor(other, 'ana'))).toBe(JSON.stringify(view));
    // Les siennes restent intactes.
    expect(viewFor(s, 'bob').combat!.players[1]!.hand).toEqual(bob.hand);
  });

  it('montre sa main, masque celle des autres et retire leurs choix', () => {
    const s = fighting();
    s.players[1]!.pending = pending(seat(s, 'bob').hand);
    const ana = viewFor(s, 'ana');
    expect(ana.combat!.players[0]!.hand).toEqual(seat(s, 'ana').hand);
    expect(ana.combat!.players[1]!.hand).toEqual(seat(s, 'bob').hand.map((_c, i) => ({ uid: `h${i}`, id: HIDDEN_CARD, up: false })));
    expect(ana.players[1]!.pending).toBeUndefined();
    const bob = viewFor(s, 'bob');
    expect(bob.combat!.players[1]!.hand).toEqual(seat(s, 'bob').hand);
    expect(bob.players[1]!.pending).toMatchObject({ id: 'q1', options: seat(s, 'bob').hand });
  });

  it('ne modifie pas l\'état et refuse un inconnu', () => {
    const s = fighting();
    const before = structuredClone(s);
    viewFor(s, 'ana');
    expect(s).toEqual(before);
    expect(() => viewFor(s, 'zoe')).toThrow('unknown-player');
  });
});
