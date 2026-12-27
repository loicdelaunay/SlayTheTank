/** Prévisions affichées avant de jouer (SPEC § 6). Ne modifie pas l'état reçu ; accepte une RunView ou un RunState. */
import type {
  CardBody, CardInst, Cond, Effect, EnemyUnit, GameEvent, IntentPreview, LiveNumbers, RunState, RunView, ShotPreview, Unit, Val, HpForecast,
} from './types.ts';
import type { Exec, Frame, ReadState, Salvo, ShotEffect } from './combat-types.ts';
import type { Reader } from './combat-read.ts';
import { lockTargets, moveOf } from './ai.ts';
import { SAFETY, SHOT, UNSOLDERED_PCT } from './balance.ts';
import {
  combatOf, costOf, enemyById, enemyDmgPcts, foesOf, livingEnemies, livingPlayers, modOf, neighbourOf, readVal, scale, seatOf, statusOf, tankById, test,
  unitById,
} from './combat-read.ts';
import { layCard, legalTargets } from './combat.ts';
import { playersEndFrames } from './combat-turn.ts';
import { newCtx, newExec, readerFor, runOne } from './effects.ts';
import { cardBody, enemyDef, potionDef } from './registry.ts';
import { aim, breachesOf, loadShell, nextHop, strike } from './shot.ts';
import type { Hop, Impact } from './shot.ts';

type Shells = Extract<Frame, { t: 'shells' }>;

/** Bac à sable : une copie jouable du combat, sans la graine (les tirages qui précèdent un tir sont quelconques). */
function sandbox(view: ReadState): RunState {
  return { ...(view as RunState), seed: 'preview', rng: {}, relicPool: [], players: structuredClone(view.players), combat: structuredClone(combatOf(view)) };
}
/** Joue ce qui précède le prochain tir (arracher du blindage, gagner de la Visée, dépenser des Pièces…) et s'arrête devant. */
function untilShot(x: Exec): Shells | undefined {
  x.auto = true;
  while (x.stack.length > 0 && livingPlayers(combatOf(x.s)).length > 0) {
    const top = x.stack.at(-1)!;
    if (top.t === 'shells') {
      if (unitById(combatOf(x.s), top.c.actor)?.alive) return top;
      x.stack.pop();
      continue;
    }
    if (top.t === 'cardDone' || top.t === 'potionDone') return undefined; // la carte a fini ses effets
    if (top.t === 'fx' && uncertain(x, top)) { top.fx = top.fx.slice(1); if (top.fx.length === 0) x.stack.pop(); continue; }
    runOne(x);
  }
  return undefined;
}
/** Un effet qui dépend d'un jet pas encore fait, ou d'une cible tirée au sort : on ne peut rien en promettre. */
function uncertain(x: Exec, { fx: [first], c }: Extract<Frame, { t: 'fx' }>): boolean {
  if (!first) return false;
  if (first.op === 'if') return x.scopes[c.scope]?.last === undefined && readsLastShot(first.c);
  const actor = unitById(combatOf(x.s), c.actor);
  return first.op !== 'shot' && 'to' in first && first.to === 'randomFoe' && actor !== undefined && foesOf(combatOf(x.s), actor).length > 1;
}
function readsLastShot(cond: Cond): boolean {
  switch (cond.k) {
    case 'lastShot': return true;
    case 'not': return readsLastShot(cond.c);
    case 'all': case 'any': return cond.cs.some(readsLastShot);
    default: return false;
  }
}

/** Copie juste ce qu'un impact, ou la suite de la carte, modifie. */
function fork(s: RunState): RunState {
  const c = combatOf(s);
  return {
    ...s,
    combat: {
      ...c,
      enemies: c.enemies.map((e) => ({ ...e, statuses: { ...e.statuses }, touchedBy: [...e.touchedBy] })),
      players: c.players.map((p) => ({ ...p, unit: { ...p.unit, statuses: { ...p.unit.statuses } }, crossfired: [...p.crossfired] })),
    },
  };
}

/** Suit un obus dans les deux issues de chaque impact. `p` : probabilité d'arriver jusqu'ici ; `dmg` : PV déjà retirés en chemin. */
interface Visit {
  /** Appelé à chaque impact possible ; faux pour ne pas suivre plus loin. */
  impact(hit: Impact, p: number): boolean;
  /** L'obus s'est arrêté dans cet état. */
  end?(s: RunState, p: number, dmg: number): void;
}
function follow(s: RunState, hop: Hop, p: number, visit: Visit, dmg = 0): void {
  const seen = (state: RunState): Impact => aim(state, hop.shell, hop.from, unitById(combatOf(state), hop.target.id)!, hop.why);
  const hit = seen(s);
  if (!visit.impact(hit, p)) { visit.end?.(s, p, dmg); return; }
  for (const pierced of [true, false]) {
    const odds = pierced ? hit.chance : 100 - hit.chance;
    if (odds === 0) continue;
    const after = fork(s);
    const same = seen(after);
    strike(after, hop.shell, same, pierced);
    const holes = breachesOf(hop.shell, pierced);
    const struck = holes > 0 ? unitById(combatOf(after), same.target.id) : undefined;
    if (struck?.side === 'enemy') struck.statuses.breche = (struck.statuses.breche ?? 0) + holes;
    const done = dmg + (pierced ? same.loss : same.graze?.loss ?? 0);
    const next = nextHop(after, hop.shell, same, pierced);
    if (next) follow(after, next, (p * odds) / 100, visit, done);
    else visit.end?.(after, (p * odds) / 100, done);
  }
}

// ─── Dégâts moyens d'une salve ────────────────────────────────────────────────────────────────────
/** Une situation possible après les obus déjà tirés : sa probabilité et les PV retirés en moyenne pour y arriver. */
interface Outcome { s: RunState; p: number; dmg: number }
/** Situations gardées après chaque obus, les plus probables d'abord : assez pour que l'arrondi ne se voie pas. */
const MAX_OUTCOMES = 48;

const signature = (s: RunState): string => {
  const c = combatOf(s);
  return JSON.stringify([c.enemies.map((e) => [e.alive, e.hp, e.armor, e.plating, e.touchedBy.length, e.statuses.breche]), c.players.map((p) => p.crossfired)]);
};
/** Tire un obus de plus depuis chaque situation et réunit celles qui se ressemblent. */
function oneShell(from: readonly Outcome[], eff: ShotEffect, salvo: Salvo, r: Reader): Outcome[] {
  const found = new Map<string, Outcome>();
  const keep = (s: RunState, p: number, dmg: number): void => {
    const key = signature(s);
    const same = found.get(key);
    if (!same) { found.set(key, { s, p, dmg }); return; }
    same.dmg = (same.dmg * same.p + dmg * p) / (same.p + p);
    same.p += p;
  };
  for (const o of from) {
    const c = combatOf(o.s);
    const aimed = salvo.target === null ? undefined : unitById(c, salvo.target);
    const targets = salvo.target === null ? foesOf(c, r.actor) : aimed?.alive ? [aimed] : salvo.strict || !aimed ? [] : [neighbourOf(c, aimed)];
    const real = targets.filter((t) => t !== undefined && t.side === 'enemy') as Unit[];
    if (real.length === 0) { keep(o.s, o.p, o.dmg); continue; }
    for (const target of real) {
      const shell = loadShell({ ...r, s: o.s, target }, eff);
      let hops = 0;
      follow(o.s, { shell, from: r.actor.id, target, why: 'aimed' }, o.p / real.length, {
        impact: (_hit, p) => p > 1e-5 && hops++ < SAFETY.segmentsPerShell,
        end: (s, p, dmg) => keep(s, p, o.dmg + dmg),
      });
    }
  }
  const best = [...found.values()].sort((a, b) => b.p - a.p).slice(0, MAX_OUTCOMES);
  const kept = best.reduce((sum, o) => sum + o.p, 0);
  return best.map((o) => ({ ...o, p: o.p / kept }));
}

// ─── Tir d'un joueur ──────────────────────────────────────────────────────────────────────────────
type Trace = Omit<ShotPreview, 'expected' | 'after'>;
/** Un tir de la carte, prêt à partir : l'état et le tireur tels qu'ils seront, Visée consommée après le tout premier obus. */
interface Volley { f: Shells; reader: Reader }

function volleys(view: RunView | RunState, playerId: string, source: string | { potion: number }, targetId?: string): { s: RunState; list: Volley[] } | null {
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
  let first: RunState | undefined;
  const list: Volley[] = [];
  for (let f = untilShot(x); f && list.length < SAFETY.repeats; f = untilShot(x)) {
    x.stack.pop();
    first ??= fork(s); // les ennemis tels que le premier obus les trouvera
    const actor = structuredClone(seat.unit);
    list.push({ f, reader: { ...readerFor(x, f.c, actor), s: fork(s) } });
    if (statusOf(seat.unit, 'visee') > 0) delete seat.unit.statuses.visee;
  }
  return first ? { s: first, list } : null;
}
const withoutAim = (u: Unit): Unit => { const { visee: _consommee, ...statuses } = u.statuses; return { ...u, statuses }; };

function trace(s: RunState, list: readonly Volley[], targetId: string | undefined): Trace | null {
  const c = combatOf(s);
  const [{ f, reader }] = list as [Volley, ...Volley[]];
  const ids = [...new Set(f.plan.map((salvo) => salvo.target))].flatMap((id) => {
    if (id !== null) return [id];
    const foes = foesOf(c, reader.actor).map((u) => u.id);
    return foes.length === 1 ? foes : foes.filter((foe) => foe === targetId); // cible au hasard : celle qu'on survole
  });
  const segments: ShotPreview['segments'] = [];
  let actor = reader.actor;
  for (const id of ids) {
    const target = unitById(c, id);
    if (!target?.alive || target.side !== 'enemy') continue;
    const chain: ShotPreview['segments'] = [];
    follow(s, { shell: loadShell({ ...reader, s, actor, target }, f.eff), from: actor.id, target, why: 'aimed' }, 100, {
      impact(hit, reach) {
        if (chain.length >= SAFETY.segmentsPerShell || reach < 0.5) return false;
        chain.push({
          from: hit.from, to: hit.target.id, facing: hit.facing, pen: hit.pen, armor: hit.armor, chance: hit.chance, dmg: hit.dmg - hit.absorbed,
          reach: Math.round(reach), why: hit.why, ...(hit.crossfire ? { crossfire: true } : {}),
          ...(f.eff.ammo && f.eff.ammo !== 'ap' ? { ammo: f.eff.ammo } : {}), ...(hit.over > 0 ? { over: hit.over } : {}), ...(hit.graze ? { graze: hit.graze.dmg - hit.graze.absorbed } : {}),
        });
        return true;
      },
    });
    segments.push(...chain);
    actor = withoutAim(actor); // consommée par le premier obus
  }
  if (segments.length === 0) return null;
  const shells = list.reduce((n, v) => n + v.f.plan.reduce((k, salvo) => k + salvo.hits, 0), 0);
  const next = follower(s, list, segments[0]!);
  return { segments, shells, ...(next ? { next } : {}) };
}
/** L'obus qui suivra le premier sur la même cible, si sa PEN ou sa chance ne sont pas les mêmes. */
function follower(s: RunState, list: readonly Volley[], first: ShotPreview['segments'][number]): ShotPreview['next'] {
  const [{ f }] = list as [Volley, ...Volley[]];
  const again = f.plan.filter((salvo) => salvo.target === null || salvo.target === first.to).reduce((n, salvo) => n + salvo.hits, 0) > 1;
  const from = again ? list[0] : list[1]?.f.plan.some((salvo) => salvo.target === null || salvo.target === first.to) ? list[1] : undefined;
  if (!from) return undefined;
  const after = fork(s);
  const target = unitById(combatOf(after), first.to)!;
  const actor = withoutAim(from.reader.actor);
  // Le tir croisé ne vaut, lui aussi, que pour le premier obus.
  if (first.crossfire) tankById(combatOf(after), actor.id)?.crossfired.push(target.id);
  const hit = aim(after, loadShell({ ...from.reader, s: after, actor, target }, from.f.eff), actor.id, target, 'aimed');
  return hit.pen === first.pen && hit.chance === first.chance ? undefined : { pen: hit.pen, chance: hit.chance };
}

/** Comme previewShot, sans les dégâts moyens : pour le simulateur, qui en demande des milliers. */
export function traceShot(view: RunView | RunState, playerId: string, source: string | { potion: number }, targetId?: string): Trace | null {
  const shot = volleys(view, playerId, source, targetId);
  return shot && trace(shot.s, shot.list, targetId);
}
/**
 * Trajet du premier obus d'une carte ou d'un ravitaillement (une chaîne par ennemi pour un tir sur tous), nombre d'obus et dégâts moyens.
 * null si rien n'est tiré, si la cible ne convient pas, ou si elle sera tirée au sort.
 */
export function previewShot(view: RunView | RunState, playerId: string, source: string | { potion: number }, targetId?: string): ShotPreview | null {
  const shot = volleys(view, playerId, source, targetId);
  const seen = shot && trace(shot.s, shot.list, targetId);
  if (!seen) return null;
  let outcomes: Outcome[] = [{ s: shot.s, p: 1, dmg: 0 }];
  for (const { f, reader } of shot.list) {
    let r = reader;
    for (const salvo of f.plan) for (let k = 0; k < salvo.hits; k++) {
      outcomes = oneShell(outcomes, f.eff, salvo, r);
      r = { ...r, actor: withoutAim(r.actor) };
    }
  }
  const expected = outcomes.reduce((sum, o) => sum + o.p * o.dmg, 0);
  const after = remaining(shot.s, shot.list);
  return { ...seen, expected: Math.round(expected * 10) / 10, ...(after ? { after } : {}) };
}

/** PV une fois tous les obus partis, sans hasard : tout ce qui peut percer perce, ou seulement ce qui en est sûr. null si une cible est tirée au sort. */
function settle(s0: RunState, list: readonly Volley[], hopeful: boolean): RunState | null {
  const s = fork(s0), c = combatOf(s);
  for (const { f, reader } of list) {
    let actor = reader.actor;
    for (const salvo of f.plan) for (let k = 0; k < salvo.hits; k++) {
      const foes = foesOf(c, reader.actor);
      if (salvo.target === null && foes.length > 1) return null;
      const aimed = salvo.target === null ? foes[0] : unitById(c, salvo.target);
      const target = aimed?.alive ? aimed : salvo.strict || !aimed ? undefined : neighbourOf(c, aimed);
      if (!target || target.side !== 'enemy') continue;
      let hop: Hop | null = { shell: loadShell({ ...reader, s, actor, target }, f.eff), from: actor.id, target, why: 'aimed' };
      actor = withoutAim(actor);
      for (let n = 0; hop && n < SAFETY.segmentsPerShell; n++) {
        const hit = aim(s, hop.shell, hop.from, unitById(c, hop.target.id)!, hop.why), pierced = hopeful ? hit.chance > 0 : hit.chance === 100;
        if (hit.crossfire) tankById(c, reader.actor.id)?.crossfired.push(hit.target.id);
        strike(s, hop.shell, hit, pierced);
        const holes = breachesOf(hop.shell, pierced);
        if (holes > 0 && hit.target.side === 'enemy') hit.target.statuses.breche = statusOf(hit.target, 'breche') + holes;
        hop = nextHop(s, hop.shell, hit, pierced);
      }
    }
  }
  return s;
}
function remaining(s: RunState, list: readonly Volley[]): Record<string, HpForecast> | null {
  const best = settle(s, list, true), sure = settle(s, list, false);
  if (!best || !sure) return null;
  const out: Record<string, HpForecast> = {};
  combatOf(s).enemies.forEach((e, i) => {
    const pierce = combatOf(best).enemies[i]!.hp, miss = combatOf(sure).enemies[i]!.hp;
    if (e.alive && (pierce !== e.hp || miss !== e.hp)) out[e.id] = { pierce: Math.max(0, pierce), ...(miss !== pierce ? { miss: Math.max(0, miss) } : {}) };
  });
  return out;
}
/** La même prévision pour une carte sans obus (dégâts directs, mines qui sautent). null si elle ne blesse personne ou s'en remet au hasard. */
export function previewDamage(view: RunView | RunState, playerId: string, uid: string, targetId?: string): Record<string, HpForecast> | null {
  const seat = view.combat && seatOf(view.combat, playerId), at = seat?.hand.findIndex((h) => h.uid === uid) ?? -1;
  if (!seat || at < 0) return null;
  const body = cardBody(seat.hand[at]!);
  if (!body.effects.some((e) => e.op === 'damage' || e.op === 'detonate' || e.op === 'tear')) return null;
  if (body.target !== 'none' && (targetId === undefined || !legalTargets(view as RunState, seat, body.target).some((u) => u.id === targetId))) return null;
  const s = sandbox(view), mine = seatOf(combatOf(s), playerId)!, rng = JSON.stringify(s.rng);
  const x = layCard(s, mine, s.players.find((p) => p.id === playerId)!, at, body.target === 'none' ? [] : [targetId!], []);
  x.stack = x.stack.filter((f) => f.t === 'fx');
  if (untilShot(x)) return null;
  if (JSON.stringify(s.rng) !== rng) return null;
  const out: Record<string, HpForecast> = {};
  view.combat!.enemies.forEach((e, i) => { const hp = combatOf(s).enemies[i]?.hp ?? e.hp; if (e.alive && hp < e.hp) out[e.id] = { pierce: Math.max(0, hp) }; });
  return Object.keys(out).length > 0 ? out : null;
}

// ─── Intention d'un ennemi ────────────────────────────────────────────────────────────────────────
/** Joue les effets certains d'une suite de tâches : les tirs et ce qui en dépend sont laissés de côté. */
function certainOnly(x: Exec, frames: readonly Frame[]): void {
  x.stack.push(...[...frames].reverse());
  while (untilShot(x)) x.stack.pop();
}
const step = (name: Extract<Frame, { t: 'step' }>['step'], unit: string): Frame => ({ t: 'step', step: name, unit });

/**
 * Ce que l'ennemi ferait si les joueurs finissaient leur tour maintenant : effets de fin de tour et durées d'abord, puis les effets
 * certains de ses voisins de gauche. Les jets à venir (tirs des autres) et la main masquée des alliés n'y sont pas.
 */
export function previewIntent(view: RunView | RunState, enemyUnitId: string): IntentPreview {
  const live = view.combat && enemyById(view.combat, enemyUnitId);
  if (!live?.alive) return { kind: 'unknown', targets: [], numbers: { dmg: [], pen: [], plating: [], first: [] } };
  // Si les voisins ou le feu l'arrêtent d'ici là, on montre quand même ce qu'il s'apprête à faire.
  return foresee(view, enemyUnitId, true) ?? foresee(view, enemyUnitId, false)!;
}
function foresee(view: RunView | RunState, enemyUnitId: string, withOthers: boolean): IntentPreview | undefined {
  const s = sandbox(view);
  const c = combatOf(s);
  const enemy = enemyById(c, enemyUnitId)!;
  const ev: GameEvent[] = [];
  const x = newExec(s, ev, null, []);
  if (c.side === 'players') {
    // Sans la défausse : la main des alliés est masquée, et elle ne change rien aux intentions.
    certainOnly(x, playersEndFrames(s).filter((f) => f.t !== 'step' || f.step !== 'endClean'));
    if (withOthers) {
      for (const e of livingEnemies(c).slice(0, livingEnemies(c).indexOf(enemy))) certainOnly(x, [step('enemyStart', e.id), step('enemyMove', e.id), step('enemyEnd', e.id)]);
      certainOnly(x, [step('enemyStart', enemy.id)]);
      if (!enemy.alive || livingPlayers(c).length === 0) return undefined;
    }
  }

  const move = moveOf(enemy);
  const aimedAt = lockTargets(s, enemy);
  const targets = reachesAll(s, enemy, move.effects, aimedAt) ? livingPlayers(c).map((p) => p.playerId) : [...enemy.targets];
  ev.length = 0;
  x.stack = [{ t: 'fx', fx: move.effects, c: newCtx(enemy.id, enemy.def, { targets: aimedAt }) }];
  const shells = untilShot(x);
  const at = (shells?.plan ?? []).flatMap((salvo) => {
    const seat = salvo.target === null ? undefined : tankById(c, salvo.target);
    return seat ? [{ u: seat.unit, id: seat.playerId, n: salvo.hits }] : [];
  });
  // Chiffres montrés au joueur qui regarde s'il est visé, sinon ceux du premier visé.
  const you = 'you' in view ? view.you : undefined;
  const shown = at.find((h) => h.id === you) ?? at[0];
  const target = shown?.u ?? seatOf(c, targets.find((id) => id === you) ?? targets[0] ?? '')?.unit;
  const out: IntentPreview = { kind: move.intent, targets, numbers: enemyNumbers(s, enemy, move.effects, target) };

  if (shells && shown) {
    const shot = (u: Unit, by: Unit): Impact => aim(s, loadShell(readerFor(x, shells.c, by, u), shells.eff), enemy.id, u, 'aimed');
    const total = at.reduce((n, h) => n + h.n, 0);
    const later = total > 1 ? withoutAim(enemy) : enemy;
    const hit = shot(shown.u, later);
    const lead = shot(at[0]!.u, enemy);
    out.shots = {
      dmg: hit.dmg, pen: hit.pen, hits: at.filter((h) => h.id === shown.id).reduce((n, h) => n + h.n, 0),
      chance: Object.fromEntries(at.map((h) => [h.id, shot(h.u, later).chance])),
      ...(total > 1 && statusOf(enemy, 'visee') > 0 ? { first: { player: at[0]!.id, pen: lead.pen, chance: lead.chance } } : {}),
    };
  }

  // Le reste de l'action, tirs mis à part, puis sa fin de tour.
  while (x.stack.length > 0) { x.stack.pop(); certainOnly(x, []); }
  const gained = (): number => ev.reduce((n, e) => n + (e.e === 'plating' && e.unit === enemy.id && e.n > 0 ? e.n : 0), 0);
  if (gained() > 0) {
    certainOnly(x, [step('upkeep', enemy.id)]);
    out.plating = gained();
  }
  const direct: Record<string, number> = {};
  for (const e of ev) {
    const p = e.e === 'damage' && e.source === 'direct' ? c.players.find((q) => q.unit.id === e.unit) : undefined;
    if (p && e.e === 'damage') direct[p.playerId] = (direct[p.playerId] ?? 0) + e.n + e.absorbed;
  }
  if (Object.keys(direct).length > 0) out.direct = direct;
  return out;
}

/** Un effet qui aura lieu touche-t-il tous les joueurs ? Une condition sur la cible est jugée pour chaque joueur visé. */
function reachesAll(s: RunState, enemy: EnemyUnit, effects: readonly Effect[], targets: readonly string[]): boolean {
  const c = combatOf(s);
  const readers: Reader[] = (targets.length > 0 ? targets : [undefined]).map((id) => ({ s, actor: enemy, x: 0, target: id === undefined ? undefined : unitById(c, id) }));
  const walk = (list: readonly Effect[] | undefined): boolean => (list ?? []).some((fx) => {
    if ('to' in fx && fx.to === 'foes') return true;
    if (fx.op === 'repeat') return walk(fx.do);
    return fx.op === 'if' && readers.some((r) => walk(test(r, fx.c) ? fx.then : fx.else));
  });
  return walk(effects);
}

// ─── Valeurs en cours, dans l'ordre de lecture ────────────────────────────────────────────────────
const shownPlating = (u: Unit, n: number): number => (statusOf(u, 'dessoude') > 0 ? scale(n, [UNSOLDERED_PCT]) : n);
const noNumbers = (): LiveNumbers => ({ dmg: [], pen: [], plating: [], first: [] });

/** Parcourt les effets comme les lit describe.ts. `fresh` : aucun obus n'est encore parti, la Visée est intacte. */
interface Teller { value(v: Val): number; shot(fx: ShotEffect, fresh: boolean): void; direct(fx: Extract<Effect, { op: 'damage' }>): void; plating(fx: Extract<Effect, { op: 'plating' }>): void; parts(then: () => boolean): boolean }
function tell(effects: readonly Effect[] | undefined, fresh: boolean, t: Teller): boolean {
  for (const fx of effects ?? []) {
    switch (fx.op) {
      case 'shot':
        t.shot(fx, fresh);
        fresh = false;
        for (const sub of [fx.onPierce, fx.onRicochet, fx.onKill]) tell(sub, false, t);
        break;
      case 'damage': t.direct(fx); break;
      case 'plating': if (typeof fx.n !== 'number' || t.value(fx.n) >= 0) t.plating(fx); break;
      case 'if': case 'spendParts': {
        const kept = [tell(fx.then, fresh, t), tell(fx.else, fresh, t)];
        fresh = kept.every(Boolean);
        break;
      }
      case 'spendAllParts': fresh = t.parts(() => tell(fx.then, fresh, t)); break;
      case 'repeat': fresh = tell(fx.do, fresh && t.value(fx.n) <= 1, t); break;
      case 'power': tell(fx.hook.do, false, t); break; // ses obus partiront un autre jour
      default: break;
    }
  }
  return fresh;
}

/** Valeurs d'une action ou d'une particularité ennemie : multiplicateurs de coop et de difficulté compris, dégâts directs aussi. */
function enemyNumbers(s: ReadState, enemy: Unit, effects: readonly Effect[], target: Unit | undefined, fresh = true): LiveNumbers {
  const out = noNumbers();
  const r: Reader = { s, actor: enemy, x: 0, target };
  const pcts = enemyDmgPcts(s, enemyDef(enemy.def));
  const teller: Teller = {
    value: (v) => readVal(r, v),
    shot(fx, isFirst) {
      const lead = loadShell(r, fx);
      const count = (fx.to === 'foes' ? livingPlayers(combatOf(s)).length : 1) * readVal(r, fx.hits ?? 1);
      const alone = isFirst && count <= 1;
      out.dmg.push(target ? aim(s, lead, enemy.id, target, 'aimed').dmg : scale(lead.dmg, lead.pcts));
      out.pen.push(alone ? lead.pen : lead.pen - statusOf(enemy, 'visee'));
      out.first.push(isFirst && !alone && statusOf(enemy, 'visee') > 0 ? lead.pen : null);
    },
    direct: (fx) => { const n = Math.max(0, readVal(r, fx.n)); out.dmg.push(fx.to === 'target' || fx.to === 'foes' || fx.to === 'randomFoe' ? scale(n, pcts) : n); },
    plating: (fx) => { const n = readVal(r, fx.n); out.plating.push(fx.to === 'self' || fx.to === 'team' ? shownPlating(enemy, n) : n); },
    parts: (then) => then(),
  };
  tell(effects, fresh, teller);
  return out;
}
/** Valeurs en cours des réactions d'un ennemi, à passer à describeEnemyTraits. */
export function traitNumbers(view: RunView | RunState, enemyUnitId: string): LiveNumbers {
  const enemy = view.combat && enemyById(view.combat, enemyUnitId);
  return enemy ? enemyNumbers(view, enemy, (enemyDef(enemy.def).hooks ?? []).flatMap((h) => h.do), undefined, false) : noNumbers();
}

type Printed = Pick<LiveNumbers, 'dmg' | 'pen' | 'plating'>;
/**
 * Valeurs courantes d'une carte, à passer telles quelles à describeCard ; `base` : les mêmes sans modificateur, pour colorer.
 * Les tableaux suivent l'ordre de lecture des effets : `dmg` réunit tirs et dégâts directs. La Visée n'est comptée dans `pen` que
 * si elle sert à tout le tir ; sinon `first` donne la PEN du premier obus.
 */
export interface CardNumbers extends LiveNumbers { base: Printed; cost: { base: CardBody['cost']; now: CardBody['cost'] } }

/** Sans vue (collection, butin) : valeurs imprimées, compteurs à 0. `targetId` précise les cartes qui lisent leur cible. */
export function cardNumbers(view: RunView | RunState | null, playerId: string, card: CardInst, targetId?: string): CardNumbers {
  const body = cardBody(card);
  const seat = view?.combat && seatOf(view.combat, playerId);
  const out: CardNumbers = { ...noNumbers(), base: { dmg: [], pen: [], plating: [] }, cost: { base: body.cost, now: costOf(card) } };
  const u = seat?.unit;
  const reads: Reader | undefined = view && seat && u
    ? { s: view, actor: u, x: 0, target: targetId === undefined ? undefined : unitById(combatOf(view), targetId) }
    : undefined;
  let x = body.cost === 'X' ? seat?.energy ?? 0 : 0;
  const value = (v: Val): number => (reads ? readVal({ ...reads, x }, v) : typeof v === 'number' ? v : Math.max(0, Math.floor(v.base ?? 0)));
  const put = (key: keyof Printed, base: number, now: number): void => { out.base[key].push(base); out[key].push(now); };
  const mod = (key: 'dmg' | 'pen'): number => (view && u ? modOf(view, u, key) : 0);

  const teller: Teller = {
    value,
    shot(fx, fresh) {
      const dmg = value(fx.dmg);
      const pen = value(fx.pen);
      put('dmg', dmg, u ? scale(Math.max(0, dmg + statusOf(u, 'puissance') + statusOf(u, 'elan') + mod('dmg')), statusOf(u, 'enraye') > 0 ? [SHOT.jammedPct] : []) : dmg);
      const now = u ? pen + statusOf(u, 'calibrage') + mod('pen') - (statusOf(u, 'aveugle') > 0 ? SHOT.blindPen : 0) : pen;
      const visee = u && fresh ? statusOf(u, 'visee') : 0;
      const alone = value(fx.hits ?? 1) * (fx.to === 'foes' && view?.combat ? livingEnemies(view.combat).length : 1) <= 1;
      put('pen', pen, now + (alone ? visee : 0));
      out.first.push(!alone && visee > 0 ? now + visee : null);
    },
    direct(fx) { const n = value(fx.n); put('dmg', n, n); },
    plating(fx) { const n = value(fx.n); put('plating', n, u && (fx.to === 'self' || fx.to === 'team') ? shownPlating(u, n) : n); },
    parts(then) {
      const before = x;
      x = seat?.parts ?? 0; // dans `then`, x compte les Pièces dépensées
      const fresh = then();
      x = before;
      return fresh;
    },
  };
  tell(body.effects, true, teller);
  for (const hook of body.inHand ?? []) tell(hook.do, false, teller);
  return out;
}
