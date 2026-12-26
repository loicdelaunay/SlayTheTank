/** Prévisions affichées avant de jouer (SPEC § 6). Ne modifie pas l'état reçu ; accepte une RunView ou un RunState. */
import type {
  CardBody, CardInst, Effect, IntentPreview, RunState, RunView, ShotPreview, Unit, Val,
} from './types.ts';
import type { Exec, Frame, ReadState } from './combat-types.ts';
import type { Reader } from './combat-read.ts';
import { lockTargets, moveOf } from './ai.ts';
import { SAFETY, SHOT, UNSOLDERED_PCT } from './balance.ts';
import {
  combatOf, costOf, enemyById, foesOf, livingPlayers, modOf, readVal, scale, seatOf, statusOf, test, unitById,
} from './combat-read.ts';
import { layCard, legalTargets } from './combat.ts';
import { decay } from './combat-turn.ts';
import { newCtx, newExec, readerFor, runOne } from './effects.ts';
import { cardBody, potionDef } from './registry.ts';
import { aim, loadShell, nextHop, strike } from './shot.ts';
import type { Hop } from './shot.ts';

type Shells = Extract<Frame, { t: 'shells' }>;

/** Bac à sable : une copie jouable du combat, sans la graine (les tirages qui précèdent un tir sont quelconques). */
function sandbox(view: ReadState): RunState {
  return { ...(view as RunState), seed: 'preview', rng: {}, relicPool: [], players: structuredClone(view.players), combat: structuredClone(combatOf(view)) };
}
/** Joue ce qui précède le premier tir (arracher du blindage, gagner de la Visée, dépenser des Pièces…). */
function untilShot(x: Exec): Shells | undefined {
  x.auto = true;
  while (x.stack.length > 0) {
    const top = x.stack.at(-1)!;
    if (top.t === 'shells') return unitById(combatOf(x.s), top.c.actor)?.alive ? top : undefined;
    if (top.t === 'cardDone' || top.t === 'potionDone') return undefined; // la carte a fini ses effets sans tirer
    runOne(x);
  }
  return undefined;
}

/** Copie juste ce qu'un impact modifie. */
function fork(s: RunState): RunState {
  const c = combatOf(s);
  return {
    ...s,
    combat: {
      ...c,
      enemies: c.enemies.map((e) => ({ ...e, touchedBy: [...e.touchedBy] })),
      players: c.players.map((p) => ({ ...p, unit: { ...p.unit }, crossfired: [...p.crossfired] })),
    },
  };
}

/** Suit l'obus dans les deux issues de chaque impact. `reach` : probabilité d'arriver jusqu'ici, en %. */
function follow(s: RunState, hop: Hop, reach: number, out: ShotPreview['segments']): void {
  if (out.length >= SAFETY.segmentsPerShell || reach < 0.5) return;
  const seen = (state: RunState): ReturnType<typeof aim> => aim(state, hop.shell, hop.from, unitById(combatOf(state), hop.target.id)!, hop.why);
  const hit = seen(s);
  out.push({
    to: hop.target.id, facing: hit.facing, pen: hit.pen, armor: hit.armor, chance: hit.chance, dmg: hit.dmg - hit.absorbed,
    reach: Math.round(reach), why: hop.why, ...(hit.crossfire ? { crossfire: true } : {}),
  });
  for (const pierced of [true, false]) {
    const odds = pierced ? hit.chance : 100 - hit.chance;
    if (odds === 0) continue;
    const after = fork(s);
    const same = seen(after);
    strike(after, hop.shell, same, pierced);
    const next = nextHop(after, hop.shell, same, pierced);
    if (next) follow(after, next, (reach * odds) / 100, out);
  }
}

/**
 * Trajet du premier obus d'une carte ou d'un ravitaillement ; une chaîne par ennemi pour un tir sur tous.
 * null si rien n'est tiré, si la cible ne convient pas, ou si elle sera tirée au sort.
 */
export function previewShot(view: RunView | RunState, playerId: string, source: string | { potion: number }, targetId?: string): ShotPreview | null {
  const seat0 = view.combat && seatOf(view.combat, playerId);
  const run0 = view.players.find((p) => p.id === playerId);
  if (!seat0?.unit.alive || !run0) return null;
  const at = typeof source === 'string' ? seat0.hand.findIndex((h) => h.uid === source) : -1;
  const potion = typeof source === 'string' ? undefined : run0.potions[source.potion];
  if (at < 0 && !potion) return null;
  const body: Pick<CardBody, 'target' | 'effects'> = potion ? potionDef(potion) : cardBody(seat0.hand[at]!);
  const legal = legalTargets(view as RunState, seat0, body.target).map((u) => u.id);
  if (body.target !== 'none' && (targetId === undefined || !legal.includes(targetId))) return null;

  const s = sandbox(view);
  const seat = seatOf(combatOf(s), playerId)!;
  const targets = body.target === 'none' || targetId === undefined ? [] : [targetId];
  const x = potion
    ? newExec(s, [], playerId, [{ t: 'fx', fx: body.effects, c: newCtx(seat.unit.id, potion, { targets }) }])
    : layCard(s, seat, s.players.find((p) => p.id === playerId)!, at, targets, []);
  const shells = untilShot(x);
  if (!shells) return null;

  const c = combatOf(s);
  const ids = [...new Set(shells.plan.map((salvo) => salvo.target))].flatMap((id) => {
    if (id !== null) return [id];
    const foes = foesOf(c, seat.unit).map((u) => u.id);
    return foes.length === 1 ? foes : foes.filter((foe) => foe === targetId); // cible au hasard : celle qu'on survole
  });
  const segments: ShotPreview['segments'] = [];
  for (const id of ids) {
    const target = unitById(c, id);
    if (!target?.alive || target.side !== 'enemy') continue;
    const chain: ShotPreview['segments'] = [];
    follow(s, { shell: loadShell(readerFor(x, shells.c, seat.unit, target), shells.eff), from: seat.unit.id, target, why: 'aimed' }, 100, chain);
    segments.push(...chain);
    delete seat.unit.statuses.visee; // consommée par le premier obus
  }
  return segments.length > 0 ? { segments } : null;
}

/** Ce que l'ennemi va faire à son tour, tel que les joueurs seront alors (les altérations à durée auront perdu 1). */
export function previewIntent(view: RunView | RunState, enemyUnitId: string): IntentPreview {
  const s = sandbox(view);
  const c = combatOf(s);
  const enemy = enemyById(c, enemyUnitId);
  if (!enemy?.alive) return { kind: 'unknown', targets: [] };
  const move = moveOf(enemy);
  if (c.side === 'players') for (const p of livingPlayers(c)) decay(newExec(s, [], null, []), p.unit);

  const everyone = livingPlayers(c).map((p) => p.playerId);
  const reads: Reader = { s, actor: enemy, x: 0 };
  let plating = 0;
  let all = false;
  walkNow(reads, move.effects, (fx) => {
    if ('to' in fx && fx.to === 'foes') all = true;
    if (fx.op === 'plating' && (fx.to === 'self' || fx.to === 'team')) plating += shownPlating(enemy, readVal(reads, fx.n));
  });
  const x = newExec(s, [], null, [{ t: 'fx', fx: move.effects, c: newCtx(enemy.id, enemy.def, { targets: lockTargets(s, enemy) }) }]);
  const targets = all ? everyone : [...enemy.targets];
  const out: IntentPreview = { kind: move.intent, targets, ...(plating > 0 ? { plating } : {}) };

  const shells = untilShot(x);
  if (!shells) return out;
  const hits = shells.plan.map((salvo) => {
    const target = salvo.target === null ? undefined : unitById(c, salvo.target);
    if (!target) return undefined;
    const shell = loadShell(readerFor(x, shells.c, enemy, target), shells.eff);
    return { id: c.players.find((p) => p.unit.id === target.id)!.playerId, n: salvo.hits, hit: aim(s, shell, enemy.id, target, 'aimed') };
  }).filter((h) => h !== undefined);
  // Chiffres montrés au joueur qui regarde s'il est visé, sinon ceux du premier visé.
  const you = 'you' in view ? view.you : undefined;
  const shown = hits.find((h) => h.id === you) ?? hits[0];
  if (!shown) return out;
  return {
    ...out,
    shots: {
      dmg: shown.hit.dmg, pen: shown.hit.pen, hits: hits.filter((h) => h.id === shown.id).reduce((n, h) => n + h.n, 0),
      chance: Object.fromEntries(hits.map((h) => [h.id, h.hit.chance])),
    },
  };
}

/** Effets qui auront lieu dans l'état actuel : une condition non remplie est sautée. */
function walkNow(r: Reader, effects: readonly Effect[], visit: (fx: Effect) => void): void {
  for (const fx of effects) {
    visit(fx);
    if (fx.op === 'if') walkNow(r, (test(r, fx.c) ? fx.then : fx.else) ?? [], visit);
    if (fx.op === 'repeat') for (let i = 0; i < Math.min(readVal(r, fx.n), SAFETY.repeats); i++) walkNow(r, fx.do, visit);
  }
}
const shownPlating = (u: Unit, n: number): number => (statusOf(u, 'dessoude') > 0 ? scale(n, [UNSOLDERED_PCT]) : n);

// ─── Nombres d'une carte ──────────────────────────────────────────────────────────────────────────
interface Numbers { dmg: number[]; pen: number[]; plating: number[] }
/**
 * Valeurs courantes d'une carte, à passer telles quelles à describeCard ; `base` : les mêmes sans modificateur, pour colorer.
 * Les tableaux suivent l'ordre de lecture des effets : `dmg` réunit tirs et dégâts directs.
 */
export interface CardNumbers extends Numbers { base: Numbers; cost: { base: CardBody['cost']; now: CardBody['cost'] } }

/** Sans vue (collection, butin) : valeurs imprimées, compteurs à 0. `targetId` précise les cartes qui lisent leur cible. */
export function cardNumbers(view: RunView | RunState | null, playerId: string, card: CardInst, targetId?: string): CardNumbers {
  const body = cardBody(card);
  const seat = view?.combat && seatOf(view.combat, playerId);
  const out: CardNumbers = { dmg: [], pen: [], plating: [], base: { dmg: [], pen: [], plating: [] }, cost: { base: body.cost, now: costOf(card) } };
  const u = seat?.unit;
  const reads: Reader | undefined = view && seat && u
    ? { s: view, actor: u, x: 0, target: targetId === undefined ? undefined : unitById(combatOf(view), targetId) }
    : undefined;
  let x = body.cost === 'X' ? seat?.energy ?? 0 : 0;
  const value = (v: Val): number => (reads ? readVal({ ...reads, x }, v) : typeof v === 'number' ? v : Math.max(0, Math.floor(v.base ?? 0)));
  const put = (key: keyof Numbers, base: number, now: number): void => { out.base[key].push(base); out[key].push(now); };
  const mod = (key: 'dmg' | 'pen'): number => (view && u ? modOf(view, u, key) : 0);

  const visit = (effects: readonly Effect[] | undefined): void => {
    for (const fx of effects ?? []) {
      switch (fx.op) {
        case 'shot': {
          const dmg = value(fx.dmg);
          const pen = value(fx.pen);
          put('dmg', dmg, u ? scale(Math.max(0, dmg + statusOf(u, 'puissance') + mod('dmg')), statusOf(u, 'enraye') > 0 ? [SHOT.jammedPct] : []) : dmg);
          put('pen', pen, u ? pen + statusOf(u, 'calibrage') + statusOf(u, 'visee') + mod('pen') - (statusOf(u, 'aveugle') > 0 ? SHOT.blindPen : 0) : pen);
          visit(fx.onPierce);
          visit(fx.onRicochet);
          visit(fx.onKill);
          break;
        }
        case 'damage': { const n = value(fx.n); put('dmg', n, n); break; }
        case 'plating': {
          const n = value(fx.n);
          if (typeof fx.n !== 'number' || n >= 0) put('plating', n, u && (fx.to === 'self' || fx.to === 'team') ? shownPlating(u, n) : n);
          break;
        }
        case 'if': case 'spendParts': visit(fx.then); visit(fx.else); break;
        case 'spendAllParts': {
          const before = x;
          x = seat?.parts ?? 0; // dans `then`, x compte les Pièces dépensées
          visit(fx.then);
          x = before;
          break;
        }
        case 'repeat': visit(fx.do); break;
        case 'power': visit(fx.hook.do); break;
        default: break;
      }
    }
  };
  visit(body.effects);
  for (const hook of body.inHand ?? []) visit(hook.do);
  return out;
}
