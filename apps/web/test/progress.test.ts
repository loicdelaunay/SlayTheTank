import { describe, expect, it } from 'vitest';
import { CARDS, LEVEL_XP, levelForXp, lockedIds, MAX_DIFFICULTY, MAX_TANK_LEVEL, RELICS, TANK_IDS, TRACKS, unlockedBy, XP, xpForRun } from '@angle-mort/engine';
import type { HistoryRun, RunProgress } from '@angle-mort/server/protocol';
import { pieceArt, relicArt } from '../src/art/cardArt.ts';
import { DICT } from '../src/i18n/dict.ts';
import { isNamed, lockOf, nextStep, paintedCount, piecesOf, reveals, tierWon, xpAfterRun, xpLines, xpOf } from '../src/progress.ts';
import { readToken } from '../src/router.ts';

const stats = { dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0 };
const run = (o: Partial<HistoryRun>, elites = 0, bosses = 0): HistoryRun => ({ id: 'r', endedAt: '', won: false, abandoned: false, difficulty: 0, act: 1, floor: 1, durationSec: 1, tank: 'casemate', players: [], deck: [], relics: [], stats: { ...stats, elites, bosses }, ...o });
const gain = (r: HistoryRun): number => xpForRun({ floors: (r.act - 1) * 16 + r.floor, elites: r.stats.elites, bosses: r.stats.bosses, won: r.won, difficulty: r.difficulty });

describe('pièces à débloquer', () => {
  it('dit la même chose que le moteur sur ce qui est verrouillé', () => {
    for (const xp of [undefined, {}, { casemate: 640, billard: 100 }, { casemate: 99999, billard: 99999, rempart: 99999, demonteur: 99999 }]) {
      const locked = new Set(lockedIds(xp ?? {}));
      for (const id of [...Object.keys(CARDS), ...Object.keys(RELICS)]) expect(!!lockOf(id, xp), id).toBe(locked.has(id));
    }
  });
  it('nomme le niveau suivant et le dernier, et garde le reste en surprise', () => {
    const at = (level: number): boolean => isNamed({ tank: 'casemate', level }, LEVEL_XP[3]!);
    expect([5, 6, MAX_TANK_LEVEL - 1, MAX_TANK_LEVEL].map(at)).toEqual([true, false, false, true]);
  });
  it('trouve le prochain niveau, et rien après le dernier', () => {
    for (const tank of TANK_IDS) {
      expect(nextStep(tank, 0)?.level).toBe(TRACKS[tank][0]?.level);
      expect(nextStep(tank, LEVEL_XP.at(-1)!)).toBeUndefined();
      expect(paintedCount(tank, 0).done).toBe(0);
      const full = paintedCount(tank, LEVEL_XP.at(-1)!);
      expect(full.done).toBe(full.all);
    }
    expect(xpOf(undefined, 'casemate')).toBe(0);
  });
  it('dessine chaque pièce, grise comme peinte', () => {
    for (const id of Object.keys({ ...CARDS, ...RELICS }).filter((x) => unlockedBy(x))) for (const painted of [false, true]) {
      const art = CARDS[id] ? pieceArt(CARDS[id], painted) : relicArt(RELICS[id]!, painted);
      expect(art.length, id).toBeGreaterThan(100);
      expect(art, id).not.toMatch(/NaN|undefined|null/);
    }
  });
});

describe('bilan d’expérience', () => {
  it('détaille un gain dont la somme tombe juste, à tous les paliers', () => {
    for (let difficulty = 0; difficulty <= MAX_DIFFICULTY; difficulty++) for (const r of [run({ difficulty, floor: 3 }), run({ difficulty, act: 2, floor: 9 }, 2, 1), run({ difficulty, act: 3, floor: 16, won: true }, 5, 3)]) {
      const lines = xpLines(r, gain(r))!;
      expect(lines.reduce((s, x) => s + x.xp, 0)).toBe(gain(r));
      expect(lines.every((x) => x.xp > 0)).toBe(true);
      expect(lines.some((x) => x.key === 'bonus')).toBe(difficulty > 0);
    }
  });
  it('compte ses lignes comme le moteur', () => {
    const r = run({ act: 3, floor: 16, won: true, difficulty: 2 }, 4, 3);
    expect(xpLines(r, gain(r))).toEqual([{ key: 'floors', n: 48, xp: 48 * XP.floor }, { key: 'elites', n: 4, xp: 4 * XP.elite }, { key: 'bosses', n: 3, xp: 3 * XP.boss }, { key: 'win', n: 1, xp: XP.win }, { key: 'bonus', n: 2, xp: Math.floor((48 * XP.floor + 4 * XP.elite + 3 * XP.boss + XP.win) * 0.2) }]);
  });
  it('garde le niveau des autres tanks, même si le compte n’est pas encore relu', () => {
    expect(xpAfterRun({ casemate: 1200, billard: 90 }, { tank: 'billard', xpAfter: 1095 })).toEqual({ casemate: 1200, billard: 1095 });
    expect(xpAfterRun({ casemate: 1200, billard: 1400 }, { tank: 'billard', xpAfter: 1095 }).billard).toBe(1400); // vieux bilan rouvert
    expect(xpAfterRun(undefined, { tank: 'billard', xpAfter: 10 })).toEqual({ billard: 10 });
  });
  it('préfère se taire plutôt que d’afficher une addition fausse', () => { expect(xpLines(run({ floor: 3 }), 31)).toBeNull(); });
});

describe('nouveautés de fin de partie', () => {
  const progress = (xpBefore: number, xpAfter: number, more: string[] = []): RunProgress => {
    const steps = TRACKS.billard.filter((s) => s.level > levelForXp(xpBefore) && s.level <= levelForXp(xpAfter));
    return { tank: 'billard', xpBefore, xpAfter, levelBefore: levelForXp(xpBefore), levelAfter: levelForXp(xpAfter), cards: [...steps.flatMap((s) => s.cards), ...more], relics: steps.flatMap((s) => s.relics) };
  };
  it('les montre niveau par niveau, puis le palier', () => {
    const out = reveals(progress(0, LEVEL_XP[2]!), 4);
    expect(out.map((x) => (x.kind === 'piece' ? x.level : 'tier'))).toEqual([...TRACKS.billard.slice(0, 2).flatMap((s) => piecesOf(s).map(() => s.level)), 'tier']);
  });
  it('suit le serveur, même pour un élément absent de la piste de ce client', () => {
    expect(reveals(progress(0, 100, ['casemate-tir']), undefined).at(-1)).toEqual({ kind: 'piece', piece: { kind: 'card', id: 'casemate-tir' }, level: 2 });
    expect(reveals({ ...progress(0, 100), cards: [], relics: [] }, undefined)).toEqual([]);
    expect(reveals(undefined, undefined)).toEqual([]);
  });
});

describe('paliers', () => {
  it('compte comme gagnés tous ceux sous le plus haut ouvert ; le dernier se lit dans les statistiques', () => {
    expect([0, 3, 4].map((n) => tierWon(n, 4))).toEqual([true, true, false]);
    expect([tierWon(MAX_DIFFICULTY, MAX_DIFFICULTY), tierWon(MAX_DIFFICULTY, MAX_DIFFICULTY, MAX_DIFFICULTY)]).toEqual([false, true]);
  });
  it('décrit chaque palier', () => { for (let n = 0; n <= MAX_DIFFICULTY; n++) expect(Object.hasOwn(DICT, `diff.${n}`), String(n)).toBe(true); });
});

describe('jeton des liens d’e-mail', () => {
  it('se lit dans le fragment, et encore dans l’ancienne forme', () => {
    expect(readToken({ hash: '#token=a%2Bb', search: '' })).toBe('a+b');
    expect(readToken({ hash: '', search: '?token=vieux' })).toBe('vieux');
    expect(readToken({ hash: '#token=neuf', search: '?token=vieux' })).toBe('neuf');
    expect(readToken({ hash: '#aide', search: '' })).toBeNull();
  });
});
