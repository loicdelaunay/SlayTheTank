/** Contrôle des ennemis, rencontres et événements : quotas de SPEC § 5, références, cohérence, dégâts attendus. */
import { describe, expect, it } from 'vitest';
import type { AiDef, Effect, EnemyDef, EncounterDef, IntentKind, L10n, MoveDef, RunEffect, StatusId, Val } from '../src/types.ts';
import enemies from '../src/content/enemies.ts';
import encounters from '../src/content/encounters.ts';
import events from '../src/content/events.ts';
import neutralCards from '../src/content/cards-neutral.ts';
import relics from '../src/content/relics.ts';

const byId = new Map(enemies.map((e) => [e.id, e]));
const enemy = (id: string): EnemyDef => {
  const def = byId.get(id);
  if (!def) throw new Error(`ennemi inconnu : ${id}`);
  return def;
};
const ACTS = [1, 2, 3] as const;
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MALUS = new Set(neutralCards.filter((c) => c.pool === 'malus').map((c) => c.id));

const BUFFS: StatusId[] = ['puissance', 'calibrage', 'visee', 'reactif', 'fumigene', 'reparation', 'vernis', 'soudure', 'blocage'];
const isBuff = (id: StatusId): boolean => BUFFS.includes(id);

function flat(effects: readonly Effect[]): Effect[] {
  return effects.flatMap((fx): Effect[] => {
    switch (fx.op) {
      case 'if': return [fx, ...flat(fx.then), ...flat(fx.else ?? [])];
      case 'repeat': return [fx, ...flat(fx.do)];
      case 'shot': return [fx, ...flat([...(fx.onPierce ?? []), ...(fx.onRicochet ?? []), ...(fx.onKill ?? [])])];
      default: return [fx];
    }
  });
}
const phasesOf = (ai: AiDef): AiDef[] => (ai.kind === 'phases' ? ai.phases.map((p) => p.ai) : [ai]);
function movesOf(ai: AiDef): string[] {
  if (ai.kind === 'cycle') return ai.seq;
  if (ai.kind === 'random') return [...ai.moves.map((m) => m.move), ...(ai.first ? [ai.first] : [])];
  return ai.phases.flatMap((p) => movesOf(p.ai));
}
const onEnter = (e: EnemyDef): Effect[] => (e.ai.kind === 'phases' ? e.ai.phases.flatMap((p) => p.onEnter ?? []) : []);
const allEffects = (e: EnemyDef): Effect[] =>
  flat([...e.moves.flatMap((m) => m.effects), ...onEnter(e), ...(e.hooks ?? []).flatMap((h) => h.do)]);
const topOf = (v: Val): number => (typeof v === 'number' ? v : v.max ?? Number.NaN);

function checkText(where: string, text: L10n, max = Infinity): void {
  for (const lang of ['fr', 'en'] as const) {
    const s = text[lang];
    expect(s.trim(), `${where} (${lang})`).toBe(s);
    expect(s.length, `${where} (${lang}) : « ${s} »`).toBeGreaterThan(0);
    expect(s.length, `${where} (${lang}) : « ${s} »`).toBeLessThanOrEqual(max);
    expect(s, `${where} (${lang}) : apostrophe ou guillemet droit`).not.toMatch(/['"]/);
  }
  expect(text.fr, `${where} : espace insécable avant la ponctuation double`).not.toMatch(/ [!?;:»]/);
}
/** Prompt d'image : 15 à 35 mots anglais, rien d'interdit par la direction artistique. */
function checkArt(where: string, art: string): void {
  const words = art.split(/\s+/).length;
  expect(words, `${where} : ${words} mots`).toBeGreaterThanOrEqual(15);
  expect(words, `${where} : ${words} mots`).toBeLessThanOrEqual(35);
  expect(art, where).not.toMatch(/\b(text|letters?|words?|writing|flags?|cross(es)?|stars?|swastika|insignia|logo|emblem|nazi|soviet|german|panzer|sherman|tiger)\b/i);
}
const unique = (list: string[]): string[] => list.filter((x, i) => list.indexOf(x) !== i);

describe('ennemis', () => {
  it('compte 42 ennemis : 9 normaux ou unités invoquées, 3 élites et 2 boss par acte', () => {
    expect(enemies).toHaveLength(42);
    for (const act of ACTS) {
      const tiers = enemies.filter((e) => e.act === act).map((e) => e.tier);
      expect(tiers.filter((x) => x === 'normal' || x === 'minion'), `acte ${act}`).toHaveLength(9);
      expect(tiers.filter((x) => x === 'elite'), `acte ${act}`).toHaveLength(3);
      expect(tiers.filter((x) => x === 'boss'), `acte ${act}`).toHaveLength(2);
    }
    expect(enemy('moustique')).toMatchObject({ act: 1, armor: 60 });
    expect(enemy('forteresse')).toMatchObject({ act: 1, armor: 160 });
  });

  it('a des ids, des noms et des silhouettes uniques', () => {
    expect(unique(enemies.map((e) => e.id))).toEqual([]);
    expect(unique(enemies.map((e) => e.name.fr))).toEqual([]);
    expect(unique(enemies.map((e) => e.name.en))).toEqual([]);
    expect(unique(enemies.map(({ look: l }) => `${l.hull}/${l.turret}/${l.gun}`))).toEqual([]);
    expect(unique(enemies.map((e) => e.look.paint.toLowerCase()))).toEqual([]);
    for (const e of enemies) {
      expect(e.id).toMatch(KEBAB);
      expect(e.look.paint, e.id).toMatch(/^#[0-9a-f]{6}$/i);
      expect(e.look.accent, e.id).toMatch(/^#[0-9a-f]{6}$/i);
      expect(e.look.size === 'xl', `${e.id} : seuls les boss et le socle sont immenses`).toBe(e.tier === 'boss' || e.id === 'socle');
    }
  });

  it('a des textes FR/EN et un prompt d’image', () => {
    for (const e of enemies) {
      checkText(e.id, e.name, 24);
      checkArt(e.id, e.art);
      expect(unique(e.moves.map((m) => m.id)), e.id).toEqual([]);
      for (const m of e.moves) {
        expect(m.id, e.id).toMatch(KEBAB);
        checkText(`${e.id}/${m.id}`, m.name, 24);
      }
    }
  });

  it('respecte les fourchettes de PV, de blindage et de PEN', () => {
    const HP = {
      normal: [[16, 44], [75, 215], [175, 460]], minion: [[16, 44], [75, 215], [175, 460]],
      elite: [[90, 125], [250, 330], [440, 545]], boss: [[210, 255], [510, 555], [820, 960]],
    } as const;
    const PEN = [[60, 140], [130, 170], [180, 260]] as const;
    const ARMOR = [[30, 160], [80, 220], [120, 270]] as const;
    for (const e of enemies) {
      // La Forteresse de la référence visuelle dépasse les 50 PV d'un normal de l'acte I : c'est voulu (SPEC § 5).
      const [lo, hi] = e.id === 'forteresse' ? [46, 51] : HP[e.tier][e.act - 1]!;
      expect(e.hp[0], e.id).toBeGreaterThanOrEqual(lo);
      expect(e.hp[1], e.id).toBeLessThanOrEqual(hi);
      expect(e.hp[0], e.id).toBeLessThan(e.hp[1]);
      expect(e.armor, e.id).toBeGreaterThanOrEqual(ARMOR[e.act - 1]![0]);
      expect(e.armor, e.id).toBeLessThanOrEqual(ARMOR[e.act - 1]![1]);
      const [penLo, penHi] = PEN[e.act - 1]!;
      for (const fx of allEffects(e)) {
        if (fx.op !== 'shot') continue;
        expect(topOf(fx.pen), e.id).toBeGreaterThanOrEqual(penLo);
        expect(topOf(fx.pen), e.id).toBeLessThanOrEqual(penHi);
      }
    }
  });

  it('a 2 à 4 coups par phase, tous utilisés, et des phases bien formées', () => {
    for (const e of enemies) {
      expect(new Set(movesOf(e.ai)), e.id).toEqual(new Set(e.moves.map((m) => m.id)));
      if (e.tier !== 'boss') expect(e.moves.length, e.id).toBeLessThanOrEqual(4);
      for (const ai of phasesOf(e.ai)) {
        const n = new Set(movesOf(ai)).size;
        expect(n, e.id).toBeGreaterThanOrEqual(2);
        expect(n, e.id).toBeLessThanOrEqual(4);
        if (ai.kind === 'random') for (const m of ai.moves) expect(m.w, e.id).toBeGreaterThan(0);
      }
      if (e.tier === 'boss') expect(e.ai.kind, e.id).toBe('phases');
      if (e.ai.kind !== 'phases') continue;
      const steps = e.ai.phases.map((p) => p.belowPct);
      expect(steps[0], e.id).toBe(100);
      expect(steps, e.id).toEqual([...steps].sort((a, b) => b - a));
      expect(unique(steps.map(String)), e.id).toEqual([]);
      e.ai.phases.forEach((p, i) => expect(Boolean(p.onEnter?.length), `${e.id} phase ${i + 1}`).toBe(i > 0));
    }
  });

  it('n’utilise que des effets qui ont un sens pour un ennemi, avec des références valides', () => {
    const OPS: Effect['op'][] = ['shot', 'damage', 'plating', 'armor', 'tear', 'status', 'cleanse', 'heal', 'loseHp', 'addCard', 'if', 'summon', 'escape'];
    for (const e of enemies) {
      for (const fx of allEffects(e)) {
        expect(OPS, `${e.id} : ${fx.op}`).toContain(fx.op);
        if (fx.op === 'addCard') {
          expect(MALUS.has(fx.card), `${e.id} : ${fx.card}`).toBe(true);
          expect(['target', 'foes'], e.id).toContain(fx.to);
        }
        if (fx.op === 'summon') {
          expect(enemy(fx.enemy).act, e.id).toBe(e.act);
          expect(['normal', 'minion'], e.id).toContain(enemy(fx.enemy).tier);
        }
        if (fx.op === 'tear') expect(fx.to, e.id).toBe('target');
        if (fx.op === 'status') {
          const onPlayers = fx.to === 'target' || fx.to === 'foes';
          // La Ballerine découvre son Flanc exprès.
          if (e.id === 'ballerine' && fx.id === 'dechenille') expect(fx.to).toBe('self');
          else expect(onPlayers, `${e.id} : ${fx.id} → ${fx.to}`).toBe(!isBuff(fx.id));
          // Décomptées avant le tour ennemi suivant : 1 ne servirait à rien.
          if (fx.id === 'fissure' || fx.id === 'dechenille') expect(fx.n, `${e.id} : ${fx.id}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('annonce des intentions conformes aux effets', () => {
    const intentOf = (m: MoveDef): IntentKind[] => {
      const fx = flat(m.effects);
      const hits = fx.some((f) => f.op === 'shot' || (f.op === 'damage' && (f.to === 'target' || f.to === 'foes')));
      const harms = fx.some((f) => f.op === 'tear' || f.op === 'addCard' || (f.op === 'status' && (f.to === 'target' || f.to === 'foes')));
      const covers = fx.some((f) => f.op === 'plating' || (f.op === 'status' && f.id === 'soudure') || (f.op === 'armor' && typeof f.n === 'number' && f.n > 0));
      if (fx.some((f) => f.op === 'escape')) return ['escape'];
      if (fx.some((f) => f.op === 'summon')) return ['summon'];
      // Un tir qui gêne ET couvre ne peut annoncer qu'une des deux choses : l'une ou l'autre convient.
      if (hits && (harms || covers)) return [...(harms ? ['attackDebuff' as const] : []), ...(covers ? ['attackDefend' as const] : [])];
      if (hits) return ['attack'];
      if (harms) return ['debuff'];
      return covers ? ['defend', 'buff'] : ['buff'];
    };
    for (const e of enemies) for (const m of e.moves) expect(intentOf(m), `${e.id}/${m.id}`).toContain(m.intent);
  });
});

// ─── Dégâts attendus ──────────────────────────────────────────────────────────────────────────────
/**
 * Espérance de dégâts par tour sur un tank passif à 6 de blindage, sans Renfort ni usure (définition de SPEC § 5), tous les ennemis
 * en vie. Les IA au hasard comptent pour la moyenne pondérée de leurs coups. Les renforts invoqués ne sont pas comptés.
 */
function expectedPerTurn(enc: EncounterDef, phase = 0, turns = 6): number[] {
  const ARMOR = 100;
  const player = { incendie: 0, fissure: 0, dechenille: 0 };
  const units = enc.enemies.map((id) => ({ def: enemy(id), puissance: 0, visee: 0, alive: true }));
  const out: number[] = [];
  for (let turn = 0; turn < turns; turn++) {
    let sum = player.incendie;
    player.incendie = Math.max(0, player.incendie - 1);
    player.fissure = Math.max(0, player.fissure - 1);
    player.dechenille = Math.max(0, player.dechenille - 1);
    for (const u of units) {
      if (!u.alive) continue;
      const ai = phasesOf(u.def.ai)[phase] ?? phasesOf(u.def.ai)[0]!;
      const total = ai.kind === 'random' ? ai.moves.reduce((n, m) => n + m.w, 0) : 1;
      const plan = ai.kind === 'random'
        ? ai.moves.map((m) => ({ id: m.move, p: m.w / total }))
        : [{ id: ai.kind === 'cycle' ? ai.seq[turn % ai.seq.length]! : '', p: 1 }];
      const visee = u.visee;
      for (const { id, p } of plan) {
        let aim = visee;
        for (const fx of u.def.moves.find((m) => m.id === id)!.effects) {
          if (fx.op === 'shot') {
            const base = typeof fx.dmg === 'number' ? fx.dmg : (fx.dmg.base ?? 0) + fx.dmg.per * 20;
            for (let h = 0; h < topOf(fx.hits ?? 1); h++) {
              const wall = player.dechenille > 0 ? Math.floor(ARMOR / 2) : ARMOR;
              const odds = Math.max(0, 100 - 2 * Math.max(0, wall - topOf(fx.pen) - aim)) / 100;
              sum += p * odds * (base + u.puissance) * (player.fissure > 0 ? 1.5 : 1);
              aim = 0;
            }
            if (p === 1) u.visee = 0;
          } else if (fx.op === 'status') {
            const n = topOf(fx.n);
            const who = fx.to === 'self' ? [u] : fx.to === 'allies' ? units.filter((o) => o !== u) : fx.to === 'team' ? units : [];
            if (fx.id === 'puissance') for (const o of who) o.puissance += p * n;
            else if (fx.id === 'visee') for (const o of who) o.visee += p * n;
            else if (fx.id === 'incendie' || fx.id === 'fissure' || (fx.id === 'dechenille' && fx.to !== 'self')) player[fx.id] += p * n;
          } else if (fx.op === 'loseHp' || fx.op === 'escape') u.alive = false;
        }
      }
    }
    out.push(sum);
  }
  return out;
}
const mean = (list: number[]): number => list.reduce((a, b) => a + b, 0) / list.length;

describe('rencontres', () => {
  const fights = (act: number, kind: EncounterDef['kind']): EncounterDef[] => encounters.filter((e) => e.act === act && e.kind === kind);

  it('respecte les quotas par acte', () => {
    for (const act of ACTS) {
      expect(fights(act, 'weak').length, `acte ${act}`).toBeGreaterThanOrEqual(4);
      expect(fights(act, 'normal').length, `acte ${act}`).toBeGreaterThanOrEqual(9);
      expect(fights(act, 'elite').length, `acte ${act}`).toBeGreaterThanOrEqual(3);
      expect(fights(act, 'elite').some((e) => e.enemies.length > 1), `acte ${act}`).toBe(true);
      expect(fights(act, 'boss'), `acte ${act}`).toHaveLength(2);
    }
  });

  it('a des ids préfixés uniques, 1 à 4 ennemis du bon acte et du bon rang, et des compositions distinctes', () => {
    expect(unique(encounters.map((e) => e.id))).toEqual([]);
    expect(unique(encounters.map((e) => e.enemies.join('+')))).toEqual([]);
    for (const e of encounters) {
      expect(e.id).toMatch(KEBAB);
      expect(e.id.startsWith(`a${e.act}${e.kind[0]}-`), e.id).toBe(true);
      expect(e.enemies.length, e.id).toBeGreaterThanOrEqual(1);
      expect(e.enemies.length, e.id).toBeLessThanOrEqual(4);
      expect(e.w ?? 1, e.id).toBeGreaterThan(0);
      const defs = e.enemies.map(enemy);
      for (const d of defs) expect(d.act, `${e.id} : ${d.id}`).toBe(e.act);
      const big = defs.filter((d) => d.tier === 'elite' || d.tier === 'boss').map((d) => d.tier);
      expect(big, e.id).toEqual(e.kind === 'elite' || e.kind === 'boss' ? [e.kind] : []);
    }
  });

  it('montre tous les ennemis', () => {
    const seen = new Set(encounters.flatMap((e) => e.enemies));
    expect(enemies.filter((e) => !seen.has(e.id)).map((e) => e.id)).toEqual([]);
  });

  it('place des cibles fragiles à côté des gros blindages, à droite comme à gauche', () => {
    // L'intérêt du ricochet : un voisin nettement moins blindé que la cible visée.
    const hop = (e: EncounterDef, i: number): number => (i + 1 < e.enemies.length ? i + 1 : i - 1);
    for (const act of ACTS) {
      const groups = encounters.filter((e) => e.act === act && e.enemies.length > 1);
      const useful = groups.filter((e) => e.enemies.some((id, i) => enemy(id).armor - enemy(e.enemies[hop(e, i)]!).armor >= 3));
      expect(useful.length / groups.length, `acte ${act}`).toBeGreaterThanOrEqual(1 / 3);
    }
  });

  it('inflige les dégâts moyens prévus par acte', () => {
    // [weak, normal, elite, boss] : bornes de la moyenne sur 6 tours (SPEC § 5). Un boss frappe moins fort par tour, mais plus longtemps.
    const BANDS: Record<EncounterDef['kind'], [number, number][]> = {
      weak: [[8, 18], [16, 32], [28, 45]],
      normal: [[10, 25], [20, 40], [33, 55]],
      elite: [[6, 22], [16, 38], [32, 45]], // sans compter Blindage réactif, réactions ni renforts
      boss: [[6, 15], [11, 25], [15, 30]],
    };
    /** Pire tour moyen acceptable : jamais assez pour détruire d'un coup un tank en bonne santé. */
    const PEAK = [50, 55, 70];
    const out: string[] = [];
    for (const e of encounters) {
      const [lo, hi] = BANDS[e.kind][e.act - 1]!;
      const boss = e.kind === 'boss' ? phasesOf(enemy(e.enemies[0]!).ai).length : 1;
      for (let phase = 0; phase < boss; phase++) {
        const turns = expectedPerTurn(e, phase);
        const label = `${e.id} phase ${phase + 1} : ${turns.map((n) => n.toFixed(0)).join(' ')}`;
        const m = mean(turns);
        if (m < lo || m > hi || Math.max(...turns) > PEAK[e.act - 1]!) out.push(`${label} (attendu ${lo} à ${hi})`);
      }
    }
    expect(out).toEqual([]);
  });
});

describe('événements', () => {
  const flatRun = (effects: readonly RunEffect[]): RunEffect[] =>
    effects.flatMap((fx) => (fx.op === 'chance' ? [fx, ...flatRun(fx.then), ...flatRun(fx.else ?? [])] : [fx]));

  it('compte 24 événements, dont 6 communs et 6 propres à chaque acte', () => {
    expect(events).toHaveLength(24);
    expect(events.filter((e) => e.acts.length === 3)).toHaveLength(6);
    for (const act of ACTS) expect(events.filter((e) => e.acts.length === 1 && e.acts[0] === act), `acte ${act}`).toHaveLength(6);
    expect(unique(events.map((e) => e.id))).toEqual([]);
    expect(unique(events.map((e) => e.title.fr))).toEqual([]);
    expect(unique(events.map((e) => e.title.en))).toEqual([]);
    for (const e of events) expect(e.id).toMatch(/^ev-[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('a des scènes de 2 à 4 phrases, 2 à 4 options et des résultats écrits', () => {
    const sentences = (s: string): number => s.split(/[.!?]+[”»\s\u00A0]*(?=\s*\S|$)/).filter((x) => x.trim() !== '').length;
    for (const e of events) {
      checkText(e.id, e.title, 24);
      checkText(e.id, e.text);
      checkArt(e.id, e.art);
      for (const lang of ['fr', 'en'] as const) {
        const n = sentences(e.text[lang]);
        expect(n, `${e.id} (${lang}) : ${n} phrases`).toBeGreaterThanOrEqual(2);
        expect(n, `${e.id} (${lang}) : ${n} phrases`).toBeLessThanOrEqual(4);
      }
      expect(e.options.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.options.length, e.id).toBeLessThanOrEqual(4);
      for (const o of e.options) {
        checkText(`${e.id}/${o.label.fr}`, o.label, 34);
        checkText(`${e.id}/${o.label.fr}`, o.result);
        expect(o.effects.length, `${e.id}/${o.label.fr}`).toBeGreaterThan(0);
        for (const fx of flatRun(o.effects)) {
          if (fx.op !== 'chance') continue;
          expect(fx.pct, e.id).toBeGreaterThan(0);
          expect(fx.pct, e.id).toBeLessThan(100);
          expect(fx.thenText && fx.elseText, e.id).toBeTruthy();
          checkText(e.id, fx.thenText!);
          checkText(e.id, fx.elseText!);
        }
      }
    }
  });

  it('laisse toujours une sortie, et n’affiche un prix que s’il peut être payé', () => {
    for (const e of events) {
      expect(e.options.at(-1)!.if, `${e.id} : dernière option`).toBeUndefined();
      for (const o of e.options) {
        const where = `${e.id}/${o.label.fr}`;
        const cost = -o.effects.reduce((n, fx) => n + (fx.op === 'scrap' && fx.n < 0 ? fx.n : 0), 0);
        const pain = o.effects.reduce((n, fx) => n + (fx.op === 'hurt' ? fx.n ?? 0 : 0), 0);
        if (cost > 0) expect(o.if, where).toEqual({ k: 'scrap', gte: cost });
        if (pain > 3 && cost === 0) expect(o.if, where).toEqual({ k: 'hp', gt: pain });
        if (o.effects.some((fx) => fx.op === 'loseRelic')) expect(o.if, where).toEqual({ k: 'hasRelics', gte: 1 });
      }
    }
  });

  it('ne donne que des pannes et des artefacts qui existent, et place les 5 artefacts d’événement', () => {
    const eventRelics = relics.filter((r) => r.rarity === 'event').map((r) => r.id);
    const given: string[] = [];
    for (const e of events) {
      for (const fx of flatRun(e.options.flatMap((o) => o.effects))) {
        if (fx.op === 'gainCard') expect(MALUS.has(fx.id), `${e.id} : ${fx.id}`).toBe(true);
        if (fx.op === 'relic') {
          expect(fx.id !== undefined || ['common', 'uncommon', 'rare'].includes(fx.rarity ?? ''), e.id).toBe(true);
          if (fx.id !== undefined) given.push(fx.id);
        }
      }
    }
    expect(given.sort()).toEqual(eventRelics.sort());
    expect(given).toHaveLength(5);
  });
});
