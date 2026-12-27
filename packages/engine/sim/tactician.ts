/**
 * Tacticien : le bot qui juge l'équilibrage. À chaque décision il essaie des suites de cartes sur des COPIES du combat, jouées par le vrai
 * moteur, puis note l'état obtenu en fin de tour : dégâts que les intentions annoncées vont faire en moyenne, risque de mort, et coût
 * probable du reste du combat (fluid.ts).
 *
 * Il ne triche pas : chaque copie reçoit une pioche rebattue et ses propres jets, sans la graine ni les tirages de la partie. Les jets
 * sont étalés sur plusieurs copies (« particules ») pour approcher une espérance avec peu d'essais.
 */
import type { Action, CardInst, CombatPlayer, CombatState, Effect, EnemyUnit, Hook, PlayerRun, RunState, StatusId, Unit } from '../src/types.ts';
import { byPlayers, COOP, MINE, SHOT, TANK_RULE } from '../src/balance.ts';
import { applyCombatAction, legalTargets } from '../src/combat.ts';
import type { EnemyInPlay } from '../src/combat-types.ts';
import { combatOf, costOf, enemyDmgPcts, livingEnemies, modOf, readVal, scale, seatOf, statusOf, test } from '../src/combat-read.ts';
import type { Reader } from '../src/combat-read.ts';
import { playersEndFrames } from '../src/combat-turn.ts';
import { newExec, run } from '../src/effects.ts';
import { enemyScaling } from '../src/difficulty.ts';
import { hookKeys } from '../src/hooks.ts';
import { moveOf } from '../src/ai.ts';
import { cardBody, enemyDef, potionDef } from '../src/registry.ts';
import { float, hashSeed } from '../src/rng.ts';
import { forecast, makeKit, POINT } from './fluid.ts';
import type { Foe, Kit, Side } from './fluid.ts';
import { answer } from './bot.ts';
import { TUNING } from './tuning.ts';

export interface TacticianOptions {
  /** Copies par essai aléatoire, et suites gardées à chaque profondeur. */
  particles: number;
  beam: number;
}
export const DEFAULT_TACTICS: TacticianOptions = { particles: 3, beam: 4 };

// ─── Hasard des copies ────────────────────────────────────────────────────────────────────────────
const BUCKETS = 64;
/** État d'un flux qui fera sortir un jet dans la tranche voulue : de quoi étaler les jets sur les copies. */
const states: number[] = (() => {
  const out = Array<number>(BUCKETS).fill(-1);
  for (let a = 1, left = BUCKETS; left > 0; a++) {
    const s = { seed: '', rng: { shot: a } as Record<string, number> };
    const b = Math.floor(float(s, 'shot') * BUCKETS);
    if (out[b]! < 0) { out[b] = a; left--; }
  }
  return out;
})();
const mix = (a: number, b: number): number => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35); h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); return (h ^ (h >>> 15)) >>> 0; };

/** Donne à la copie `m` sur `n` un jeu de flux tel que son prochain jet tombe dans sa tranche, différente pour chaque copie. */
function reroll(s: RunState, m: number, n: number, salt: number): void {
  const turn = mix(salt, 17);
  const shift = turn % n;
  const slice = (m * (n > 2 && turn & 64 ? n - 1 : 1) + shift) % n;
  const inside = mix(salt, 91) / 2 ** 32;
  s.rng = {
    shot: states[Math.min(BUCKETS - 1, Math.floor(((slice + inside) / n) * BUCKETS))]!,
    misc: mix(salt, m * 7 + 1), ai: mix(salt, m * 7 + 2), shuffle: mix(salt, m * 7 + 3),
  };
}

// ─── Copies ───────────────────────────────────────────────────────────────────────────────────────
const copyCards = (list: readonly CardInst[]): CardInst[] => { const out: CardInst[] = Array(list.length); for (let i = 0; i < list.length; i++) out[i] = { ...list[i]! }; return out; };
const copyUnit = <T extends Unit>(u: T): T => ({ ...u, statuses: { ...u.statuses } });
const copyStates = <T>(map: Record<string, T>): Record<string, T> => { const out: Record<string, T> = {}; for (const k in map) out[k] = { ...map[k]! }; return out; };
const EMPTY_POOL: string[][] = [];
/**
 * Copie ce qu'un combat peut modifier, et rien d'autre : bien moins cher qu'une copie complète. `first` : première copie d'un état réel.
 * Entre copies, statistiques, pioche et historiques sont partagés : la recherche ne les lit pas, ou ne fait que les remplacer.
 */
export function copyFight(s: RunState, first = false): RunState {
  const c = s.combat!;
  return {
    ...s, seed: 'copie', relicPool: EMPTY_POOL, rng: { ...s.rng },
    players: s.players.map((p) => ({ ...p, deck: [], stats: first ? { ...p.stats } : p.stats, potions: [...p.potions], relics: p.relics.map((r) => ({ ...r })) })),
    combat: {
      ...c,
      players: c.players.map((p) => ({
        ...p, unit: copyUnit(p.unit), hand: copyCards(p.hand), draw: first ? copyCards(p.draw) : [...p.draw], discard: [...p.discard], exhaust: [...p.exhaust],
        powers: p.powers.map((w) => ({ ...w, state: { ...w.state } })), mods: { ...p.mods }, crossfired: [...p.crossfired], turrets: p.turrets.map((x) => ({ ...x })), counters: { ...p.counters },
        hookState: copyStates(p.hookState),
      })),
      enemies: c.enemies.map((e) => {
        if (!e.alive) return e;
        const { powers, mods } = e as EnemyInPlay;
        return {
          ...copyUnit(e), history: first ? [...e.history] : e.history, touchedBy: [...e.touchedBy], hookState: e.hookState.map((h) => ({ ...h })),
          ...(powers ? { powers: powers.map((w) => ({ ...w, state: { ...w.state } })) } : {}), ...(mods ? { mods: { ...mods } } : {}),
        };
      }),
    },
  };
}

// ─── Ce que les intentions annoncées vont faire ───────────────────────────────────────────────────
interface Incoming {
  /** PV perdus en moyenne, probabilité d'être détruit, blindage et Renfort restants. */
  loss: number; death: number; armor: number; plating: number;
  /** Suites hors dégâts : feu, altérations, pannes, en PV. */
  nuisance: number;
  /** Renvois et piquants : PV perdus par chaque ennemi. */
  back: number[];
}
const NUISANCE: Partial<Record<StatusId, number>> = { fissure: 3, enraye: 3, dessoude: 1.5, dechenille: 3.5, aveugle: 3 };

const pierces = (pen: number, armor: number): number => Math.max(0, 1 - (Math.max(0, armor - pen) * SHOT.chancePerMm) / 100);
/** Dégâts des mines déjà posées devant un ennemi, Renfort déduit. */
function minesOf(s: RunState, c: CombatState, e: EnemyUnit): number {
  const n = statusOf(e, 'mine');
  if (n === 0) return 0;
  const author = c.players.find((q) => q.unit.id === e.minedBy)?.unit;
  return Math.max(0, n * (MINE.dmg + (author ? modOf(s, author, 'mineDmg') : 0)) - e.plating);
}
let odds = new Float64Array(256);
let spare = new Float64Array(256);
function incoming(s: RunState, c: CombatState, seat: CombatPlayer, foes: readonly EnemyUnit[]): Incoming {
  const u = seat.unit;
  const rempart = u.def === 'rempart';
  const wear = Math.max(0, SHOT.wear + modOf(s, u, 'wear'));
  let armor = u.armor;
  // Les altérations à durée du joueur perdent 1 avant le tour adverse.
  let detracked = statusOf(u, 'dechenille') >= 2;
  let cracked = statusOf(u, 'fissure') >= 2;
  let varnish = statusOf(u, 'vernis');
  const smoke = statusOf(u, 'fumigene') > 0 ? SHOT.smokePen : 0;
  const spikes = statusOf(u, 'reactif');
  const keep = rempart ? (TANK_RULE.rempart.returnDmgPct + modOf(s, u, 'bounceDmgPct')) / 100 : 0;
  const cap = u.hp + u.plating;
  if (odds.length <= cap) { odds = new Float64Array(cap * 2); spare = new Float64Array(cap * 2); }
  odds[0] = 1;
  let top = 0; // plus grand dégât possible jusqu'ici
  let nuisance = 0;
  const back = foes.map(() => 0);
  const power = foes.map((e) => statusOf(e, 'puissance'));
  const aim = foes.map((e) => statusOf(e, 'calibrage'));
  const sight = foes.map((e) => statusOf(e, 'visee'));

  const hit = (dmg: number, p: number): void => {
    if (dmg <= 0 || p <= 0) return;
    const reach = Math.min(cap, top + dmg);
    spare.fill(0, 0, reach + 1);
    for (let d = 0; d <= top; d++) {
      const q = odds[d]!;
      if (q === 0) continue;
      spare[d]! += q * (1 - p);
      spare[Math.min(cap, d + dmg)]! += q * p;
    }
    [odds, spare] = [spare, odds];
    top = reach;
  };

  foes.forEach((e, i) => {
    if (statusOf(e, 'incendie') + minesOf(s, c, e) >= e.hp) return; // le feu l'arrête avant qu'il agisse
    const def = enemyDef(e.def);
    const mine = e.targets.includes(seat.playerId);
    const pcts = enemyDmgPcts(s, def);
    if (statusOf(e, 'enraye') > 0) pcts.push(SHOT.jammedPct);
    const basePen = modOf(s, e, 'pen') - (statusOf(e, 'aveugle') > 0 ? SHOT.blindPen : 0);
    const flankFoe = Math.floor(e.armor / 2);
    const r: Reader = { s, actor: e, target: u, x: 0 };
    const touches = (to: string | undefined): boolean => to === 'foes' || ((to ?? 'target') === 'target' && mine);
    const walk = (effects: readonly Effect[]): void => {
      for (const fx of effects) {
        switch (fx.op) {
          case 'shot': {
            const hits = readVal(r, fx.hits ?? 1);
            const raw = readVal(r, fx.dmg) + modOf(s, e, 'dmg');
            const pen = readVal(r, fx.pen) + basePen;
            const share = fx.to === 'randomFoe' ? 1 / Math.max(1, c.players.length) : touches(fx.to) ? 1 : 0;
            for (let k = 0; k < hits; k++) {
              if (share > 0) {
                const flank = detracked || fx.mods?.flank;
                const opposed = flank ? (rempart && seat.stance === 'face' ? 0 : armor / 2) : armor;
                const p = pierces(pen + aim[i]! + sight[i]! - smoke, opposed) * share;
                const dmg = scale(Math.max(0, raw + power[i]!), cracked ? [...pcts, SHOT.crackedPct] : pcts);
                hit(dmg, p);
                const miss = share - p;
                armor = Math.max(0, armor - miss * wear);
                if (keep > 0) back[i]! += miss * Math.floor(dmg * keep) * pierces(pen + aim[i]!, flankFoe);
                back[i]! += p * spikes;
              }
              sight[i] = 0;
            }
            break;
          }
          case 'damage': if (touches(fx.to)) hit(scale(Math.max(0, readVal(r, fx.n)), pcts.slice(0, 2)), 1); break;
          case 'tear': if (touches(fx.to)) armor = Math.max(0, armor - readVal(r, fx.n)); break;
          case 'status': {
            const n = readVal(r, fx.n);
            if (fx.to === 'target' || fx.to === 'foes') {
              if (!touches(fx.to)) break;
              if (varnish > 0) { varnish--; nuisance += 1; break; }
              if (fx.id === 'incendie') { const now = statusOf(u, 'incendie'); nuisance += n * now + (n * (n + 1)) / 2; } else {
                if (fx.id === 'dechenille') detracked = true;
                if (fx.id === 'fissure') cracked = true;
                nuisance += (fx.id === 'enraye' || fx.id === 'aveugle' || fx.id === 'dessoude' ? n : n - 1) * (NUISANCE[fx.id] ?? 1);
              }
              break;
            }
            foes.forEach((_, j) => {
              if ((fx.to === 'self' && j !== i) || (fx.to === 'allies' && j === i)) return;
              if (fx.id === 'puissance') power[j]! += n;
              else if (fx.id === 'calibrage') aim[j]! += n;
              else if (fx.id === 'visee') sight[j]! += n;
            });
            break;
          }
          case 'addCard': if (touches(fx.to)) nuisance += (fx.n ?? 1) * 1.5; break;
          case 'if': walk(test(r, fx.c) ? fx.then : fx.else ?? []); break;
          case 'repeat': for (let k = readVal(r, fx.n); k > 0; k--) walk(fx.do); break;
          default: break;
        }
      }
    };
    walk(moveOf(e).effects);
  });
  let loss = 0;
  let kept = 0;
  for (let d = 0; d <= top; d++) { const q = odds[d]!; loss += q * Math.max(0, d - u.plating); kept += q * Math.max(0, u.plating - d); }
  return { loss, death: top >= cap ? odds[cap]! : 0, armor, plating: kept, nuisance, back };
}

// ─── Valeur d'une fin de tour ─────────────────────────────────────────────────────────────────────
/** Ce qui ne change pas pendant une décision : styles de jeu, débits déjà calculés. */
interface Mind { me: string; lean: number; kits: Map<string, Kit>; known: Set<string> }

/** Ce que valent `hp` PV à la fin du combat. Négatif : le combat est sans doute perdu, mais tenir plus longtemps vaut toujours mieux. */
function comfort(hp: number, perHp: number): number {
  const slope = perHp + TUNING.safety / TUNING.scale;
  return hp >= 0 ? hp * perHp + TUNING.safety * (1 - Math.exp(-hp / TUNING.scale)) : -60 * slope * (1 - Math.exp(hp / 60));
}
const DEATH = -400;
/** Un PV vaut moins quand l'acte se termine : le boss vaincu, l'équipe est réparée. */
export function hpPrice(s: RunState): number {
  if (s.combat?.kind !== 'boss') return 1;
  return s.act === 3 ? 0.05 : 0.35;
}

function kitOf(mind: Mind, s: RunState, c: CombatState, seat: CombatPlayer, p: PlayerRun): Kit {
  const u = seat.unit;
  const size = seat.hand.length + seat.draw.length + seat.discard.length;
  let key = `${seat.playerId}|${seat.exhaust.length}|${seat.powers.length}|${size}`;
  for (const k in seat.mods) key += `${k}${seat.mods[k as keyof typeof seat.mods]}`;
  let kit = mind.kits.get(key);
  if (!kit) {
    const deck = [...seat.hand, ...seat.draw, ...seat.discard];
    kit = makeKit({
      tank: p.tank, cards: deck, relics: p.relics, allies: c.players.length - 1, mods: seat.mods, powers: seat.powers.map((w): Hook => w.hook),
      draw: u.def === 'rempart' ? 0.5 : 0, // il change de posture un tour sur deux environ
    });
    // Les déclencheurs du tank sont comptés ailleurs : pioche de la posture, Affût.
    kit.hooks = kit.hooks.slice(p.tank === 'casemate' || p.tank === 'rempart' ? 1 : 0);
    mind.kits.set(key, kit);
  }
  return { ...kit, power: statusOf(u, 'puissance'), aim: statusOf(u, 'calibrage') / POINT, cadence: statusOf(u, 'cadence') };
}

/** Valeur, en PV, de l'état `s` si tout le monde finissait son tour maintenant. */
function worth(s0: RunState, mind: Mind, detail?: { forecast?: ReturnType<typeof forecast> }): number {
  let s = s0;
  let c = combatOf(s);
  let seat = seatOf(c, mind.me)!;
  const price = hpPrice(s);
  if (!seat.unit.alive) return DEATH;
  if (livingEnemies(c).length === 0) {
    let sum = 0;
    for (const p of c.players) sum += p.unit.alive ? comfort(p.unit.hp, price) : comfort(1, price);
    return sum + 3;
  }
  // Cartes piochées pendant la suite : elles ne valent que si l'énergie suit.
  let fresh = 0;
  if (mind.known.size > 0) {
    let energy = seat.energy;
    for (const card of seat.hand) {
      if (mind.known.has(card.uid)) continue;
      const cost = costOf(card);
      if (cost === 'unplayable') { fresh -= 1; continue; }
      const n = cost === 'X' ? Math.max(1, energy) : cost;
      if (n <= energy) { fresh += TUNING.fresh * Math.max(0.6, n); energy -= n; } else fresh += 0.4;
    }
  }
  const aimed = seat.unit.def === 'casemate' ? 40 * seat.energy : 0;
  // Effets de fin de tour : joués pour de vrai s'il y en a, sinon seule la Soudure compte.
  if (hookKeys(s, seat.unit, 'turnEnd').length > (seat.unit.def === 'casemate' ? 1 : 0) || seat.turrets.length > 0) {
    s = copyFight(s);
    const x = newExec(s, [], null, playersEndFrames(s));
    x.auto = true;
    run(x);
    c = combatOf(s);
    seat = seatOf(c, mind.me)!;
    if (!seat.unit.alive) return DEATH;
    if (livingEnemies(c).length === 0) return comfort(seat.unit.hp, price) + 3;
    // Les altérations à durée viennent de perdre 1 : on les remet pour que `incoming` compte juste.
    for (const id of ['fissure', 'enraye', 'dessoude', 'dechenille', 'aveugle'] as const) if (statusOf(seat.unit, id) > 0) seat.unit.statuses[id]! += 1;
  } else {
    const weld = statusOf(seat.unit, 'soudure');
    if (weld > 0 || aimed > 0) {
      seat = { ...seat, unit: copyUnit(seat.unit) };
      seat.unit.plating += statusOf(seat.unit, 'dessoude') > 0 ? Math.floor(weld * 0.75) : weld;
      if (aimed > 0) seat.unit.statuses.visee = statusOf(seat.unit, 'visee') + aimed;
      const mine = seat;
      c = { ...c, players: c.players.map((p) => (p.playerId === mind.me ? mine : p)) };
    }
  }
  const foes = livingEnemies(c);
  const back = foes.map(() => 0);
  const sides: Side[] = [];
  const danger: { hp: number; death: number; loss: number }[] = [];
  for (const q of c.players) {
    if (!q.unit.alive) continue;
    const u = q.unit;
    const p = s.players.find((x) => x.id === q.playerId)!;
    const inc = incoming(s, c, q, foes);
    inc.back.forEach((n, i) => { back[i]! += n; });
    const kit = kitOf(mind, s, c, q, p);
    let { loss } = inc;
    // Un allié qui n'a pas fini son tour va encore se couvrir et tirer.
    const waiting = q !== seat && !q.ready ? Math.min(1, q.energy / 3) : 0;
    if (waiting > 0) loss *= 1 - 0.45 * waiting;
    const fire = statusOf(u, 'incendie');
    loss += inc.nuisance + (fire * (fire + 1)) / 2;
    const heal = (statusOf(u, 'reparation') * (statusOf(u, 'reparation') + 1)) / 2;
    const hold = statusOf(u, 'blocage') > 0 ? inc.plating : Math.min(inc.plating, Math.max(0, modOf(s, u, 'platingKept')));
    // Ce qui est temporaire expire ; le Rempart, lui, pourra se remettre de face quand il le faudra.
    const face = u.def === 'rempart' ? TANK_RULE.rempart.faceArmor : 0;
    const base = u.armor - Math.max(0, u.tempArmor) + (q.stance === 'face' ? -0.25 : 0.75) * face;
    sides.push({
      kit, hp: Math.max(1, u.hp - loss), maxHp: u.maxHp, armor: Math.max(0, base - (u.armor - inc.armor)) / POINT, plating: hold, turrets: q.turrets.map((x) => ({ kind: x.kind, level: x.level })),
      sight: statusOf(u, 'visee') / POINT, weld: statusOf(u, 'soudure'), spikes: statusOf(u, 'reactif'), fire: 0,
      crack: Math.max(0, statusOf(u, 'fissure') - 2), jam: Math.max(0, statusOf(u, 'enraye') - 1), blind: Math.max(0, statusOf(u, 'aveugle') - 1),
      smoke: Math.max(0, statusOf(u, 'fumigene') - 1), heal: 0, parts: q.parts, cards: u.def === 'rempart' && q.stance === 'mobile' ? 1 : 0,
    });
    danger.push({ hp: u.hp + Math.min(heal, u.maxHp - u.hp) * 0.8, death: inc.death * (1 - 0.7 * waiting), loss });
  }
  const pending = c.players.reduce((n, q) => n + (q !== seat && q.unit.alive && !q.ready ? Math.min(1, q.energy / 3) : 0), 0);
  const line: Foe[] = foes.map((e, i) => {
    const def = enemyDef(e.def);
    const harder = enemyScaling(s.difficulty, def.tier);
    const next = announced(e);
    const fire = statusOf(e, 'incendie');
    return {
      id: e.def, hp: e.hp - back[i]! - fire - minesOf(s, c, e) - (pending * 9) / foes.length, maxHp: e.maxHp, armor: Math.max(0, e.armor - Math.max(0, e.tempArmor) + next.armor) / POINT, breach: statusOf(e, 'breche'), mines: 0,
      plating: next.plating + statusOf(e, 'soudure') + (statusOf(e, 'blocage') > 0 ? e.plating : 0), power: statusOf(e, 'puissance') + next.power, aim: statusOf(e, 'calibrage') / POINT,
      stage: e.phase, scale: byPlayers(COOP.enemyDmg, c.players.length) * harder.dmg, pen: (harder.pen + (def.mods?.pen ?? 0)) / POINT,
      crack: Math.max(0, statusOf(e, 'fissure') - 1), detrack: Math.max(0, statusOf(e, 'dechenille') - 1), jam: Math.max(0, statusOf(e, 'enraye') - 1),
      blind: Math.max(0, statusOf(e, 'aveugle') - 1), fire: Math.max(0, fire - (modOf(s, seat!.unit, 'keepFire') > 0 ? 0 : 1)), smoke: Math.max(0, statusOf(e, 'fumigene') - 1) + next.smoke, reactive: statusOf(e, 'reactif'),
    };
  });
  const future = forecast(line, sides, mind.lean, c.turn + 1);
  if (detail) detail.forecast = future;
  const each = (future.loss * TUNING.future) / sides.length;
  let sum = 0;
  for (const d of danger) sum += (1 - d.death) * comfort(d.hp - d.loss - each, price) + d.death * DEATH;
  for (const q of c.players) if (!q.unit.alive) sum += comfort(1 - each * 0.3, price);
  return sum + fresh - TUNING.turn * future.turns;
}

/** Effets sur lui-même de l'action annoncée : ils seront là à notre prochain tour. */
function announced(e: EnemyUnit): { plating: number; armor: number; power: number; smoke: number } {
  const out = { plating: 0, armor: 0, power: 0, smoke: 0 };
  for (const fx of moveOf(e).effects) {
    if (!('to' in fx) || (fx.to !== 'self' && fx.to !== 'team') || !('n' in fx) || typeof fx.n !== 'number') continue;
    if (fx.op === 'plating') out.plating += fx.n;
    else if (fx.op === 'armor') out.armor += fx.n;
    else if (fx.op === 'status' && fx.id === 'puissance') out.power += fx.n;
    else if (fx.op === 'status' && fx.id === 'fumigene') out.smoke += fx.n;
  }
  return out;
}

// ─── Recherche ────────────────────────────────────────────────────────────────────────────────────
interface Node { copies: RunState[]; path: Action[]; key: string; /** Famille de la dernière carte, et vrai si la suite respecte l'ordre habituel. */ family: number; tidy: boolean; value: number; rank: number; cost: number; /** Actions jouées avant le premier hasard. */ sure: number }

/** Prix d'un ravitaillement, en PV : on le garde pour les gros combats. */
function potionPrice(s: RunState, p: PlayerRun, id: string): number {
  const rare = { common: 1, uncommon: 1.2, rare: 1.5 }[potionDef(id).rarity];
  const full = p.potions.every((x) => x !== null) ? 0.7 : 1;
  const kind = combatOf(s).kind;
  return (kind === 'boss' ? (s.act === 3 ? 0.5 : 2.5) : kind === 'elite' ? 6 : 11) * rare * full * TUNING.potion;
}

/** Joue une action sur une copie ; un choix ouvert est réglé comme le bot le réglerait. Vrai si le hasard a servi. */
function act(s: RunState, me: string, action: Action): boolean {
  const { shot, misc, ai, shuffle } = s.rng;
  const seat = seatOf(s.combat!, me)!;
  const drawn = seat.draw.length;
  applyCombatAction(s, me, action, []);
  for (let guard = 0; guard < 6; guard++) {
    const pending = s.players.find((p) => p.id === me)!.pending;
    if (!pending) break;
    applyCombatAction(s, me, answer(pending), []);
  }
  return s.rng.shot !== shot || s.rng.misc !== misc || s.rng.ai !== ai || s.rng.shuffle !== shuffle || seat.draw.length !== drawn;
}

interface Option { action: Action; key: string; cost: number; family: number }
/** Ordre habituel : préparer (0), tirer (1), se couvrir (2). Le bot essaie d'abord celui-là ; les autres ordres d'un même jeu de cartes sont rares à compter. */
const families = new Map<string, number>();
function familyOf(id: string): number {
  let n = families.get(id);
  if (n === undefined) {
    const body = cardBody({ id, up: false });
    n = body.effects.every((e) => e.op === 'plating') ? 2 : body.effects[0]?.op === 'shot' && !body.effects.some((e) => e.op === 'draw' || e.op === 'energy') ? 1 : 0;
    // Ce qui lit le Renfort, le Blindage ou les cartes déjà jouées se joue en dernier : c'est tout le principe des combos.
    const reads = JSON.stringify(body.effects);
    if (/"of":"(plating|armor|cardsThisTurn|piercesThisTurn|ricochetsThisTurn|tornThisTurn)"/.test(reads)) n = reads.startsWith('[{"op":"plating","n":{"per":1,"of":"plating"') || reads.startsWith('[{"op":"armor"') ? 2.5 : 3;
    families.set(id, n);
  }
  return n;
}
function options(s: RunState, mind: Mind, potions: boolean): Option[] {
  const c = combatOf(s);
  const seat = seatOf(c, mind.me)!;
  const p = s.players.find((x) => x.id === mind.me)!;
  const out: Option[] = [];
  const seen = new Set<string>();
  const add = (target: 'enemy' | 'ally' | 'none', name: string, make: (target?: string) => Action, cost: number, family: number): void => {
    if (target === 'none') { out.push({ action: make(), key: name, cost, family }); return; }
    for (const u of legalTargets(s, seat, target)) out.push({ action: make(u.id), key: `${name}>${u.id}`, cost, family });
  };
  for (const card of seat.hand) {
    if (mind.known.size > 0 && !mind.known.has(card.uid)) continue; // piochée dans une copie : inconnue en vrai
    const cost = costOf(card);
    if (cost === 'unplayable' || (typeof cost === 'number' && cost > seat.energy) || (cost === 'X' && seat.energy === 0)) continue;
    const name = `${card.id}${card.up ? '+' : ''}${cost}`;
    if (seen.has(name)) continue;
    seen.add(name);
    add(cardBody(card).target, name, (target) => ({ t: 'play', card: card.uid, ...(target ? { target } : {}) }), 0, familyOf(card.id));
  }
  if (potions) {
    p.potions.forEach((id, slot) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      add(potionDef(id).target, id, (target) => ({ t: 'potion', slot, ...(target ? { target } : {}) }), potionPrice(s, p, id), 0);
    });
  }
  if (seat.unit.def === 'rempart' && !seat.stanceUsed) { const is = seat.stance === 'face' ? 'mobile' : 'face'; out.push({ action: { t: 'stance', is }, key: is, cost: 0, family: 0 }); }
  return out;
}

/** Meilleure suite d'actions pour ce tour. `sure` : combien peuvent être jouées sans nouveau calcul. */
export function planTurn(real: RunState, me: string, o: TacticianOptions = DEFAULT_TACTICS, kits = new Map<string, Kit>()): { path: Action[]; sure: number } {
  const c0 = combatOf(real);
  const seat0 = seatOf(c0, me)!;
  const salt0 = hashSeed(`${me}|${real.act}|${real.floor}|${c0.turn}|${seat0.hand.map((h) => h.uid).join()}|${seat0.energy}|${c0.enemies.map((e) => e.hp).join()}`);
  const root = copyFight(real, true);
  // Pioche inconnue : la copie n'en garde que le contenu.
  const mind: Mind = { me, lean: 1, kits, known: new Set(seat0.hand.map((h) => h.uid)) };
  let best = -Infinity;
  for (const lean of TUNING.leans) {
    const detail: { forecast?: ReturnType<typeof forecast> } = {};
    const v = worth(root, { ...mind, lean }, detail);
    if (v > best) { best = v; mind.lean = lean; }
  }
  const start: Node = { copies: [root], path: [], key: '', value: best, rank: best, cost: 0, sure: 0, family: 0, tidy: true };
  const hard = c0.kind !== 'combat';
  const shaken = best < comfort(seat0.unit.hp * 0.45, 1); // le combat tourne mal : on ouvre la caisse
  const spread = (from: RunState, m: number, salt: number): RunState => {
    const s = copyFight(from);
    reroll(s, m, o.particles, salt);
    for (const p of s.combat!.players) shuffleInPlace(p.draw, mix(salt0, m * 13 + 5)); // la vraie pioche est inconnue
    return s;
  };
  let top = start;
  let front: Node[] = [start];
  for (let depth = 0; depth < 12 && front.length > 0; depth++) {
    const found = new Map<string, Node>();
    for (const node of front) {
      const lead = node.copies[0]!;
      if (livingEnemies(combatOf(lead)).length === 0 || !seatOf(combatOf(lead), me)!.unit.alive) continue;
      for (const opt of options(lead, mind, (hard || shaken) && node.path.length < 4)) {
        const key = node.key ? [...node.key.split('|'), opt.key].sort().join('|') : opt.key;
        const tidy = node.tidy && opt.family >= node.family;
        const known = found.get(key);
        if (known && (known.tidy || !tidy)) continue;
        const salt = mix(salt0, depth + 1);
        let copies: RunState[];
        let random = false;
        if (node.copies.length === 1) {
          const first = spread(lead, 0, salt);
          random = act(first, me, opt.action);
          copies = [first];
          if (random) for (let m = 1; m < o.particles; m++) { const s = spread(lead, m, salt); act(s, me, opt.action); copies.push(s); }
        } else {
          copies = node.copies.map((from, m) => {
            const s = copyFight(from);
            reroll(s, m, o.particles, salt);
            const seat = seatOf(combatOf(s), me)!;
            // Dans certaines copies le combat est fini, la carte partie ou l'énergie dépensée : le coup y est sans effet.
            if (livingEnemies(combatOf(s)).length === 0 || !seat.unit.alive) return s;
            const action = retarget(s, me, opt.action);
            if (action) act(s, me, action);
            return s;
          });
          random = true;
        }
        let value = 0;
        let energy = 0;
        for (const s of copies) { value += worth(s, mind); energy += seatOf(combatOf(s), me)!.energy; }
        const cost = node.cost + opt.cost;
        value = value / copies.length - cost;
        const next: Node = {
          copies, path: [...node.path, opt.action], key, family: opt.family, tidy, value, rank: value + (TUNING.energy * energy) / copies.length, cost,
          sure: random || node.copies.length > 1 ? Math.max(1, node.copies.length > 1 ? node.sure : node.path.length + 1) : node.path.length + 1,
        };
        if (!known || value > known.value) found.set(key, next);
      }
    }
    for (const n of found.values()) if (n.value > top.value + 1e-6) top = n;
    front = [...found.values()].sort((a, b) => b.rank - a.rank).slice(0, o.beam);
  }
  return { path: top.path, sure: Math.max(1, top.sure) };
}
/** Même coup dans une autre copie ; si la cible y est déjà détruite, la première encore en vie. */
function retarget(s: RunState, me: string, action: Action): Action | null {
  const seat = seatOf(combatOf(s), me)!;
  if (action.t === 'stance') return seat.stanceUsed || seat.stance === action.is ? null : action;
  if (action.t === 'play') {
    const card = seat.hand.find((h) => h.uid === action.card);
    if (!card) return null;
    const cost = costOf(card);
    if (cost === 'unplayable' || (typeof cost === 'number' && cost > seat.energy)) return null;
  }
  if ('target' in action && action.target?.startsWith('e:') && !combatOf(s).enemies.some((e) => e.id === action.target && e.alive)) {
    return { ...action, target: livingEnemies(combatOf(s))[0]!.id };
  }
  return action;
}
function shuffleInPlace(list: CardInst[], salt: number): void {
  list.sort((a, b) => (a.uid < b.uid ? -1 : 1)); // efface d'abord l'ordre réel
  for (let i = list.length - 1; i > 0; i--) { const j = mix(salt, i) % (i + 1); const x = list[i]!; list[i] = list[j]!; list[j] = x; }
}

/** Mémoire d'une partie : la suite déjà calculée, tant qu'aucun hasard ne l'a démentie. */
export interface TurnPlan { act: number; floor: number; turn: number; queue: Action[]; hand: string; others: string; kits: Map<string, Kit> }
const handKey = (seat: CombatPlayer): string => seat.hand.map((h) => h.uid).join();
/** Change dès qu'un allié joue : la suite prévue n'est plus sûre. */
const othersKey = (c: CombatState, me: string): string => c.players.map((q) => (q.playerId === me ? '' : `${q.hand.length}:${q.energy}:${q.discard.length}:${q.ready}`)).join();

export function combatMove(s: RunState, me: string, plans: Map<string, TurnPlan>, o: TacticianOptions = DEFAULT_TACTICS): Action {
  const p = s.players.find((x) => x.id === me)!;
  if (p.pending) return answer(p.pending);
  const c = combatOf(s);
  const seat = seatOf(c, me)!;
  const plan = plans.get(me);
  const others = othersKey(c, me);
  if (plan && plan.others === others && plan.act === s.act && plan.floor === s.floor && plan.turn === c.turn && plan.hand === handKey(seat) && plan.queue.length > 0) {
    const next = plan.queue.shift()!;
    if (next.t === 'play') plan.hand = seat.hand.filter((h) => h.uid !== next.card).map((h) => h.uid).join();
    return next;
  }
  const kits = plan && plan.act === s.act && plan.floor === s.floor ? plan.kits : new Map<string, Kit>();
  const { path, sure } = planTurn(s, me, o, kits);
  const first = path[0] ?? { t: 'ready', on: true };
  const queue = path.slice(1, sure);
  if (path.length > 0 && path.length === sure) queue.push({ t: 'ready', on: true });
  const hand = first.t === 'play' ? seat.hand.filter((h) => h.uid !== first.card).map((h) => h.uid).join() : handKey(seat);
  plans.set(me, { act: s.act, floor: s.floor, turn: c.turn, queue, hand, others, kits });
  return first;
}

/** Valeur de chaque premier coup possible, pour comprendre une décision du bot. */
export function explain(real: RunState, me: string): string[] {
  const root = copyFight(real, true);
  const seat = seatOf(combatOf(root), me)!;
  const out: string[] = [];
  for (const lean of TUNING.leans) {
    const mind: Mind = { me, lean, kits: new Map(), known: new Set(seat.hand.map((h) => h.uid)) };
    const show = (label: string, s: RunState): void => {
      const detail: { forecast?: ReturnType<typeof forecast> } = {};
      const v = worth(s, mind, detail);
      const f = detail.forecast;
      out.push(`${lean} ${label.padEnd(60)} ${v.toFixed(2)}${f ? `  suite -${f.loss.toFixed(1)} PV en ${f.turns.toFixed(1)} tours, reste ${f.left.toFixed(0)}` : ''}`);
    };
    show('(fin du tour)', root);
    for (const o of options(root, mind, true)) { const s = copyFight(root); reroll(s, 0, 1, 5); act(s, me, o.action); show(JSON.stringify(o.action), s); }
  }
  return out;
}
