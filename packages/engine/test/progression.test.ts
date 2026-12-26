import { describe, expect, it } from 'vitest';
import { applyAction, CARDS, createRun, legalActions, LEVEL_XP, levelForXp, levelProgress, lockedIds, MAX_TANK_LEVEL, RELICS, TANK_IDS, TANKS, TRACKS, unlockedBy, unlocksBetween, viewFor, xpForRun } from '../src/index.ts';
import type { RunState } from '../src/index.ts';

const ALL = lockedIds({});

describe('progression', () => {
  it('pistes : ids existants, uniques, jamais indispensables au départ', () => {
    expect(new Set(ALL).size).toBe(ALL.length);
    for (const tank of TANK_IDS) {
      expect(TRACKS[tank].map((s) => s.level)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(TRACKS[tank].flatMap((s) => s.cards)).toHaveLength(15);
      expect(TRACKS[tank].flatMap((s) => s.relics)).toHaveLength(7);
      for (const s of TRACKS[tank]) {
        for (const id of s.cards) {
          const def = CARDS[id];
          expect(def, id).toBeDefined();
          expect([tank, 'neutral'], id).toContain(def!.pool);
          expect(['common', 'uncommon', 'rare'], id).toContain(def!.rarity);
          expect(def!.coopOnly ?? false, id).toBe(false);
          expect(TANKS[tank]!.deck).not.toContain(id);
        }
        for (const id of s.relics) {
          const def = RELICS[id];
          expect(def, id).toBeDefined();
          expect([undefined, tank], id).toContain(def!.tank);
          expect(['starter', 'event'], id).not.toContain(def!.rarity);
        }
      }
      const open = Object.values(CARDS).filter((c) => c.pool === tank && !ALL.includes(c.id));
      const count = (r: string): number => open.filter((c) => c.rarity === r).length;
      expect([count('common'), count('uncommon'), count('rare')]).toEqual([13, 7, 3]);
    }
    expect(Object.values(RELICS).filter((r) => r.rarity === 'boss' && !ALL.includes(r.id)).length).toBeGreaterThanOrEqual(8);
  });

  it('niveaux et expérience', () => {
    expect(MAX_TANK_LEVEL).toBe(10);
    LEVEL_XP.forEach((xp, i) => {
      expect(levelForXp(xp)).toBe(i + 1);
      if (i > 0) expect(levelForXp(xp - 1)).toBe(i);
    });
    expect(levelProgress(350)).toEqual({ level: 3, have: 50, need: 300 });
    expect(levelProgress(9999)).toEqual({ level: 10, have: 5499, need: 0 });
    expect(xpForRun({ floors: 48, elites: 5, bosses: 3, won: true, difficulty: 0 })).toBe(980);
    expect(xpForRun({ floors: 10, elites: 1, bosses: 0, won: false, difficulty: 5 })).toBe(187);
    expect(unlocksBetween('billard', 0, 320).map((s) => s.level)).toEqual([2, 3]);
    expect(unlocksBetween('billard', 320, 320)).toEqual([]);
    expect(lockedIds({ casemate: 4500, billard: 4500, rempart: 4500, demonteur: 4500 })).toEqual([]);
    expect(unlockedBy('billard-triangle')).toEqual({ tank: 'billard', level: 10 });
    expect(unlockedBy('billard-tir')).toBeUndefined();
  });

  it('un élément verrouillé n’est jamais proposé, et chacun garde ses propres verrous en coop', () => {
    for (let n = 0; n < 24; n++) {
      const tank = TANK_IDS[n % 4]!, coop = n % 3 === 0;
      let s: RunState = createRun({
        seed: `verrous-${n}`, difficulty: 0,
        players: [{ id: 'a', name: 'A', tank, locked: ALL }, ...(coop ? [{ id: 'b', name: 'B', tank }] : [])],
      }).state;
      expect(viewFor(s, 'a').players[0]!.locked).toEqual(ALL);
      expect(s.relicPool[0]!.filter((id) => ALL.includes(id))).toEqual([]);
      if (coop) expect(s.relicPool[1]!.some((id) => ALL.includes(id))).toBe(true);
      let x = n * 7919 + 1;
      for (let k = 0; k < 500 && s.phase !== 'defeat' && s.phase !== 'victory'; k++) {
        // Tanks increvables : on veut traverser un maximum de butins, marchands et événements.
        for (const p of s.combat?.players ?? []) p.unit.hp = p.unit.maxHp;
        for (const e of s.combat?.enemies ?? []) e.hp = Math.min(e.hp, 4);
        const who = s.players[k % s.players.length]!.id, acts = legalActions(s, who);
        if (!acts.length) continue;
        x = (x * 48271) % 2147483647;
        s = applyAction(s, who, acts[x % acts.length]!).state;
        const me = s.players[0]!;
        const seen = [
          ...me.deck.map((c) => c.id), ...me.relics.map((r) => r.id), ...(me.rewards ?? []).flatMap((r) => r.ids ?? []),
          ...(me.shop ?? []).flatMap((i) => i.id ?? []), ...(me.pending?.options ?? []).map((c) => c.id),
          ...(s.combat?.players[0]?.hand ?? []).map((c) => c.id),
        ];
        expect(seen.filter((id) => ALL.includes(id))).toEqual([]);
      }
    }
  });
});
