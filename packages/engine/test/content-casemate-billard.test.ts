/** Contrôle des tanks et des 80 cartes Casemate et Billard : quotas (SPEC § 5), textes, références, cohérence, et chaque carte jouée pour de vrai. */
import { describe, expect, it } from 'vitest';
import { applyCombatAction, startCombat } from '../src/combat.ts';
import billard from '../src/content/cards-billard.ts';
import casemate from '../src/content/cards-casemate.ts';
import tanks from '../src/content/tanks.ts';
import { describeCard, plainText } from '../src/describe.ts';
import { cardBody, CARDS, ENCOUNTERS, RELICS } from '../src/registry.ts';
import { createRun } from '../src/run.ts';
import { isDebuff, STATUS_IDS } from '../src/statuses.ts';
import type {
  CardBody, CardDef, CardType, Cond, Counter, Effect, GameEvent, Hook, L10n, Rarity, RunState, StatusId, TankId, Trigger, Val,
} from '../src/types.ts';

const PACKS = [['casemate', casemate], ['billard', billard]] as const;
const ALL: CardDef[] = [...casemate, ...billard];

// ─── Parcours des effets ──────────────────────────────────────────────────────────────────────────
/** Déclencheurs qui fournissent une unité ennemie à `to: 'target'`. */
const TARGETED: Trigger[] = ['pierce', 'ricochet', 'pierced', 'deflect', 'crossfire', 'tear'];
interface Seen { effect: Effect; hook?: Hook; inShot: boolean }

function walk(effects: readonly Effect[], at: Omit<Seen, 'effect'>, out: Seen[] = []): Seen[] {
  for (const effect of effects) {
    out.push({ effect, ...at });
    switch (effect.op) {
      case 'shot': for (const sub of [effect.onPierce, effect.onRicochet, effect.onKill]) walk(sub ?? [], { ...at, inShot: true }, out); break;
      case 'if': case 'spendParts': walk(effect.then, at, out); walk(effect.else ?? [], at, out); break;
      case 'spendAllParts': walk(effect.then, at, out); break;
      case 'repeat': walk(effect.do, at, out); break;
      case 'power': walk(effect.hook.do, { hook: effect.hook, inShot: false }, out); break;
      default: break;
    }
  }
  return out;
}
const seen = (body: CardBody): Seen[] => walk(body.effects, { inShot: false });
/** Chaque carte dans ses deux états, grise et peinte. */
const BODIES: [label: string, def: CardDef, body: CardBody][] = ALL.flatMap((def): [string, CardDef, CardBody][] => [
  [def.id, def, def], [`${def.id}+`, def, { ...def, ...def.up }],
]);
function vals(e: Effect): Val[] {
  if (e.op === 'shot') return [e.dmg, e.pen, ...(e.hits === undefined ? [] : [e.hits])];
  return 'n' in e && e.n !== undefined ? [e.n] : [];
}
const condCounters = (c: Cond): Counter[] => (c.k === 'counter' ? [c.of] : c.k === 'not' ? condCounters(c.c) : c.k === 'all' || c.k === 'any' ? c.cs.flatMap(condCounters) : []);
const countersOf = (list: readonly Seen[]): Counter[] => list.flatMap(({ effect, hook }) => [
  ...vals(effect).flatMap((v) => (typeof v === 'number' ? [] : [v.of])), ...(effect.op === 'if' ? condCounters(effect.c) : []), ...(hook?.if ? condCounters(hook.if) : []),
]);

describe('tanks', () => {
  it('décrit les quatre tanks de la SPEC', () => {
    expect(tanks.map((t) => [t.id, t.maxHp, t.armor, t.energy])).toEqual([['casemate', 74, 100, 3], ['billard', 76, 90, 3], ['rempart', 80, 120, 3], ['demonteur', 78, 100, 3]]);
  });
  it('donne à chacun 4 tirs, 4 renforts, 2 spéciales et son artefact de départ', () => {
    for (const t of tanks) {
      expect(t.deck).toHaveLength(10);
      expect(t.deck.filter((id) => id === `${t.id}-tir`)).toHaveLength(4);
      expect(t.deck.filter((id) => id === `${t.id}-renfort`)).toHaveLength(4);
      expect(t.deck).toEqual(expect.arrayContaining([`${t.id}-special-1`, `${t.id}-special-2`]));
      for (const id of t.deck) expect(CARDS[id], id).toMatchObject({ pool: t.id, rarity: 'starter' });
      expect(RELICS[t.relic], t.relic).toMatchObject({ rarity: 'starter', tank: t.id });
    }
  });
  it('porte en données les règles propres qui peuvent l’être', () => {
    const by = Object.fromEntries(tanks.map((t) => [t.id, t])) as Record<TankId, (typeof tanks)[number]>;
    expect(by.billard.mods).toEqual({ bounces: 2, bounceDmgPct: 50, bounceDmg: 4, bouncePen: 20 });
    expect(by.casemate.hooks.map((h) => h.on)).toEqual(['turnEnd']);
    expect(by.rempart.hooks.map((h) => h.on)).toEqual(['turnStart']);
  });
});

describe.each(PACKS)('paquet %s', (pack, cards) => {
  it('respecte les quotas : 4 de départ, 16 communes, 12 peu communes, 8 rares', () => {
    const n = (r: Rarity): number => cards.filter((c) => c.rarity === r).length;
    expect([cards.length, n('starter'), n('common'), n('uncommon'), n('rare')]).toEqual([40, 4, 16, 12, 8]);
  });
  it('a des ids uniques, préfixés, en kebab-case', () => {
    expect(new Set(cards.map((c) => c.id)).size).toBe(40);
    for (const c of cards) { expect(c.id).toMatch(new RegExp(`^${pack}-[a-z0-9]+(-[a-z0-9]+)*$`)); expect(c.pool).toBe(pack); }
  });
  it('mélange les types de cartes', () => {
    const n = (t: CardType): number => cards.filter((c) => c.type === t).length;
    expect(n('shot')).toBeGreaterThanOrEqual(16);
    expect(n('maneuver')).toBeGreaterThanOrEqual(11);
    expect(n('system')).toBeGreaterThanOrEqual(5);
    expect(cards.filter((c) => c.type === 'system' && c.rarity === 'common')).toEqual([]);
  });
  it('garde des coûts jouables', () => {
    for (const c of cards) if (typeof c.cost === 'number') expect(c.cost, c.id).toBeLessThanOrEqual(3);
    expect(cards.filter((c) => c.cost === 0).length).toBeGreaterThanOrEqual(3);
  });
});

describe('les 80 cartes', () => {
  it('ont des noms courts, bilingues et uniques dans tout le jeu', () => {
    for (const lang of ['fr', 'en'] as const) {
      const owners = new Map<string, string[]>();
      for (const c of [...Object.values(CARDS), ...Object.values(RELICS)]) {
        const key = c.name[lang].toLowerCase();
        owners.set(key, [...(owners.get(key) ?? []), c.id]);
      }
      for (const c of ALL) {
        expect(c.name[lang].length, c.id).toBeGreaterThan(2);
        expect(c.name[lang].length, c.id).toBeLessThanOrEqual(24);
        expect(owners.get(c.name[lang].toLowerCase()), c.name[lang]).toEqual([c.id]);
      }
    }
  });
  it('ont une typographie soignée', () => {
    const texts = (l: L10n | undefined): [string, string][] => (l ? [[l.fr, l.en]] : []);
    for (const [frText, enText] of [...ALL.flatMap((c) => [...texts(c.name), ...texts(c.flavor)]), ...tanks.flatMap((t) => [...texts(t.name), ...texts(t.pitch), ...texts(t.role)])]) {
      expect(frText).not.toMatch(/ [:;!?%»]|'| {2}|^ | $/);
      expect(enText).not.toMatch(/[ \u00A0][:;!?%]|'| {2}|^ | $/);
    }
  });
  it('ont une illustration décrite en 15 à 35 mots, sans texte ni emblème réel', () => {
    for (const { id, art } of [...ALL, ...tanks]) {
      const words = art.split(/\s+/).length;
      expect(words, `${id} : ${words} mots`).toBeGreaterThanOrEqual(15);
      expect(words, `${id} : ${words} mots`).toBeLessThanOrEqual(35);
      expect(art, id).not.toMatch(/\b(flag|cross|crosses|star|stars|swastika|letters?|words?|text|logo|numbers?|panzer|tiger|sherman|german|soviet|american)\b/i);
      expect(art, id).not.toMatch(/[à-ÿ]/);
    }
    expect(new Set(ALL.map((c) => c.art)).size).toBe(80);
  });
  it('changent vraiment une fois peintes, sans jamais empirer leur coût', () => {
    for (const c of ALL) {
      expect(c.up, c.id).toBeDefined();
      const up = { ...c, ...c.up };
      expect(JSON.stringify([up.cost, up.effects, up.exhaust, up.retain, up.innate]), c.id).not.toBe(JSON.stringify([c.cost, c.effects, c.exhaust, c.retain, c.innate]));
      if (typeof c.cost === 'number' && typeof up.cost === 'number') expect(up.cost, c.id).toBeLessThanOrEqual(c.cost);
      expect(up.target, c.id).toBe(c.target);
      const texts = [false, true].map((painted) => `${painted ? up.cost : c.cost} ${describeCard({ id: c.id, up: painted }, 'fr')}`);
      expect(texts[0], c.id).not.toBe(texts[1]);
    }
  });
  it('ne visent que ce qu’elles peuvent viser', () => {
    for (const [label, def, body] of BODIES) {
      const needs = seen(body).filter(({ effect, hook, inShot }) => !hook && !inShot
        && ((effect.op === 'shot' ? effect.to ?? 'target' : 'to' in effect ? effect.to : undefined) === 'target'
          || (effect.op === 'if' && JSON.stringify(effect.c).includes('"target'))));
      expect(body.target === 'none', `${label} : cible ${body.target}`).toBe(needs.length === 0);
      expect(def.type === 'shot', `${label} : un Tir tire`).toBe(seen(body).some(({ effect, hook }) => effect.op === 'shot' && !hook));
    }
  });
  it('n’utilisent `target` dans un pouvoir que si le déclencheur fournit une cible', () => {
    for (const [label, , body] of BODIES) for (const { effect, hook } of seen(body)) {
      if (hook && 'to' in effect && effect.to === 'target') expect(TARGETED, label).toContain(hook.on);
    }
  });
  it('ne lisent X que si elles coûtent X', () => {
    // Dans un pouvoir « mine » ou « tear », x compte ce qui vient d’exploser ou d’être arraché.
    for (const [label, , body] of BODIES) expect(countersOf(seen(body).filter((s) => !s.hook)).includes('x'), label).toBe(body.cost === 'X');
  });
  it('ne citent que des cartes et des altérations existantes, dans le bon sens', () => {
    for (const [label, , body] of BODIES) for (const { effect } of seen(body)) {
      if (effect.op === 'addCard') expect(CARDS[effect.card], label).toBeDefined();
      if (effect.op !== 'status') continue;
      expect(STATUS_IDS, label).toContain(effect.id);
      if (effect.to !== 'self') expect(isDebuff(effect.id), `${label} : bonus donné à l’ennemi`).toBe(true);
    }
  });
  it('posent sur soi au moins 2 tours d’une altération négative à durée, sinon elle expire avant le tour ennemi', () => {
    // Fumigène et Arc-boutement ne sont décomptés qu'après avoir servi : 1 suffit.
    const timed: StatusId[] = ['dechenille', 'fissure', 'aveugle', 'enraye', 'dessoude'];
    for (const [label, , body] of BODIES) for (const { effect, hook } of seen(body)) {
      if (effect.op === 'status' && effect.to === 'self' && !hook && timed.includes(effect.id)) expect(effect.n, label).toBeGreaterThanOrEqual(2);
    }
  });
  it('n’ont ni op réservée aux ennemis ni ressource d’un autre tank', () => {
    const banned: Effect['op'][] = ['summon', 'escape', 'parts', 'spendParts', 'spendAllParts', 'stance'];
    for (const [label, , body] of BODIES) for (const { effect } of seen(body)) expect(banned, label).not.toContain(effect.op);
  });
  it('n’ont pas de pouvoir qui se relance lui-même', () => {
    for (const [label, , body] of BODIES) for (const { effect, hook } of seen(body)) if (hook && ['pierce', 'ricochet'].includes(hook.on)) expect(effect.op, label).not.toBe('shot');
  });
});

describe('axes de deck', () => {
  const having = (cards: readonly CardDef[], test: (s: Seen, body: CardBody) => boolean): number => cards.filter((c) => seen(c).some((s) => test(s, c))).length;
  const modsOf = ({ effect }: Seen): object => (effect.op === 'shot' ? effect.mods ?? {} : effect.op === 'mod' ? effect.mods : {});
  it('Casemate : Visée et PEN, Brochette, mines, gros obus', () => {
    expect(having(casemate, ({ effect, hook }) => (effect.op === 'status' && effect.id === 'mine') || effect.op === 'detonate' || hook?.on === 'mine' || (effect.op === 'mod' && 'mineDmg' in effect.mods))).toBeGreaterThanOrEqual(9);
    expect(having(casemate, ({ effect }) => effect.op === 'status' && ['visee', 'calibrage'].includes(effect.id))).toBeGreaterThanOrEqual(8);
    expect(having(casemate, ({ effect, hook }) => (hook !== undefined && ['turnStart', 'turnEnd'].includes(hook.on)) || (effect.op === 'handPick' && effect.action === 'retain'))).toBeGreaterThanOrEqual(4);
    expect(having(casemate, (s) => 'through' in modsOf(s) || ('to' in s.effect && s.effect.to === 'foes'))).toBeGreaterThanOrEqual(5);
    expect(having(casemate, ({ effect }, body) => effect.op === 'shot' && (body.cost === 'X' || Number(body.cost) >= 2))).toBeGreaterThanOrEqual(6);
  });
  it('Billard : ricochets voulus, salves, rebonds dopés, vitesse', () => {
    const wantsRicochet = ({ effect, hook }: Seen): boolean => hook?.on === 'ricochet' || (effect.op === 'shot' && Boolean(effect.onRicochet))
      || (effect.op === 'if' && effect.c.k === 'lastShot') || countersOf([{ effect, inShot: false }]).some((k) => k.startsWith('ricochets'));
    expect(having(billard, wantsRicochet)).toBeGreaterThanOrEqual(7);
    expect(having(billard, ({ effect }) => (effect.op === 'shot' && effect.ammo === 'mg') || (effect.op === 'status' && effect.id === 'cadence'))).toBeGreaterThanOrEqual(7);
    expect(having(billard, ({ effect }) => effect.op === 'shot' && effect.hits !== undefined)).toBeGreaterThanOrEqual(6);
    expect(having(billard, (s) => ['bounceDmg', 'bouncePen', 'bounces', 'tearOnRicochet'].some((k) => k in modsOf(s)))).toBeGreaterThanOrEqual(8);
    expect(billard.filter((c) => c.cost === 0).length).toBeGreaterThanOrEqual(6);
  });
});

// ─── Chaque carte jouée dans un vrai combat ───────────────────────────────────────────────────────
function battle(tank: TankId, seed: string): RunState {
  const { state } = createRun({ seed, difficulty: 0, players: [{ id: 'j1', name: 'Essai', tank }] });
  const crowd = Object.values(ENCOUNTERS).filter((e) => e.act === 1).sort((a, b) => b.enemies.length - a.enemies.length)[0]!;
  startCombat(state, crowd.id, 'combat', []);
  const c = state.combat!;
  for (const e of c.enemies) { e.hp = 500; e.maxHp = 500; }
  const seat = c.players[0]!;
  seat.unit.hp = seat.unit.maxHp = 500;
  seat.energy = 5;
  return state;
}
/** Répond aux choix ouverts avec les premières options. */
function settle(s: RunState, ev: GameEvent[]): void {
  for (let guard = 0; s.players[0]!.pending; guard++) {
    if (guard > 10) throw new Error('choix sans fin');
    const p = s.players[0]!.pending;
    applyCombatAction(s, 'j1', { t: 'choose', id: p.id, uids: p.options.slice(0, p.min).map((o) => o.uid) }, ev);
  }
}

describe('jeu réel', () => {
  it.each(ALL.flatMap((c): [string, CardDef, boolean][] => [[c.id, c, false], [`${c.id}+`, c, true]]))('%s se joue et a un effet', (label, def, up) => {
    const s = battle(def.pool as TankId, label);
    const seat = s.combat!.players[0]!;
    seat.unit.statuses.visee = 80;
    s.combat!.enemies.forEach((e) => { e.statuses.mine = 1; });
    seat.counters.ricochetsThisTurn = 2;
    seat.discard.push({ uid: 'x1', id: def.pool + '-tir', up: false });
    seat.hand.push({ uid: 'x0', id: def.id, up });
    const passives = (): string => JSON.stringify([seat.powers.length, seat.mods, seat.hand.filter((c) => c.costThisTurn === 0).length]);
    const before = passives();
    const ev: GameEvent[] = [];
    const target = s.combat!.enemies.find((e) => e.alive)!.id;
    applyCombatAction(s, 'j1', { t: 'play', card: 'x0', ...(cardBody({ id: def.id, up }).target === 'enemy' ? { target } : {}) }, ev);
    settle(s, ev);
    expect(passives() !== before || ev.some((e) => !['cardPlayed', 'energy', 'exhaust'].includes(e.e)), label).toBe(true);
    // Le tour se termine et le suivant s'ouvre sans erreur, pouvoirs compris.
    applyCombatAction(s, 'j1', { t: 'ready', on: true }, ev);
    settle(s, ev);
    expect(s.combat!.turn).toBe(2);
  });
  it('le Casemate gagne 40 mm de Visée par énergie gardée, et Moteur coupé la convertit en Renfort', () => {
    const s = battle('casemate', 'affut');
    const seat = s.combat!.players[0]!;
    seat.energy = 3;
    seat.hand = [{ uid: 'x0', id: 'casemate-moteur-coupe', up: false }];
    seat.unit.statuses = {};
    const ev: GameEvent[] = [];
    applyCombatAction(s, 'j1', { t: 'play', card: 'x0' }, ev);
    applyCombatAction(s, 'j1', { t: 'ready', on: true }, ev);
    const gained = (id: StatusId): number => ev.reduce((n, e) => n + (e.e === 'status' && e.unit === 'p:j1' && e.id === id && e.n > 0 ? e.n : 0), 0);
    expect(gained('visee')).toBe(120 + 40); // Affût, puis l'artefact de départ au tour suivant
    expect(ev.find((e) => e.e === 'plating' && e.unit === 'p:j1')).toMatchObject({ n: 15 });
  });
  it('la Bille fétiche revient en main quand elle ricoche', () => {
    for (let i = 0; i < 30; i++) {
      const s = battle('billard', `bille-${i}`);
      const seat = s.combat!.players[0]!;
      seat.hand = [{ uid: 'x0', id: 'billard-bille-fetiche', up: true }];
      const ev: GameEvent[] = [];
      applyCombatAction(s, 'j1', { t: 'play', card: 'x0', target: s.combat!.enemies[0]!.id }, ev);
      const aimed = ev.flatMap((e) => (e.e === 'shot' ? e.segments : [])).find((seg) => seg.why === 'aimed')!;
      const back = seat.hand.filter((c) => c.id === 'billard-bille-fetiche');
      expect(back.map((c) => c.up)).toEqual(aimed.result === 'ricochet' ? [true] : []);
    }
  });
});

describe('textes', () => {
  it('se lisent seuls, dans les deux langues', () => {
    for (const [label, def] of BODIES) for (const lang of ['fr', 'en'] as const) expect(plainText(describeCard({ id: def.id, up: label.endsWith('+') }, lang)).length, label).toBeGreaterThan(10);
  });
});
