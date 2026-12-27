/**
 * Interprète des effets de combat. Une exécution est une pile de tâches en JSON : chaque tâche fait une petite chose et
 * empile ses suites. Un choix de cartes suspend la pile dans PendingChoice.resume ; elle repart après `choose`.
 */
import type {
  Ammo, CardInst, CombatPlayer, Cond, Effect, GameEvent, Mods, PendingChoice, RunState, ShotSegment, StatusId, To, Trigger, Unit, Val,
} from './types.ts';
import type { Ctx, EnemyInPlay, Exec, Frame, PickSource, Scope, ShotEffect, Suspended } from './combat-types.ts';
import type { Reader } from './combat-read.ts';
import {
  alliesOf, combatOf, costOf, enemyById, enemyDmgPcts, foesOf, livingEnemies, livingPlayers, modOf, neighbourOf, readVal, runPlayer, scale, seatOf,
  statusOf, tankById, test, unitById, unitId,
} from './combat-read.ts';
import { announce } from './ai.ts';
import { AMMO, MINE, PLAYER, SAFETY, UNSOLDERED_PCT } from './balance.ts';
import { claimHook, findHook, hookKeys } from './hooks.ts';
import { spawnEnemy } from './combat-setup.ts';
import { runStep } from './combat-turn.ts';
import { cardBody, cardDef, CARDS, enemyDef, isUpgradable } from './registry.ts';
import { chance, int, pick, shuffle } from './rng.ts';
import { aim, loadShell, nextHop, strike, strip } from './shot.ts';
import { isDebuff, isMark, STATUS_IDS } from './statuses.ts';
import { enterStance, salvageParts } from './tanks-rules.ts';
import { deploy, fireTurrets, growTurrets, turretShot } from './turrets.ts';

// ─── Exécution ────────────────────────────────────────────────────────────────────────────────────
export const newCtx = (actor: string, source: string, more: Partial<Ctx> = {}): Ctx =>
  ({ actor, targets: [], x: 0, scope: 0, depth: 0, source, ...more });

/** `stack` est donnée dans l'ordre d'exécution. */
export function newExec(s: RunState, ev: GameEvent[], owner: string | null, stack: Frame[], scope: Scope = {}): Exec {
  return { s, ev, owner, stack: stack.reverse(), scopes: [scope], budget: SAFETY.triggersPerAction, after: [], halted: false };
}
export function resumeExec(s: RunState, ev: GameEvent[], saved: Suspended): Exec {
  return { ...saved, s, ev, after: [], halted: false };
}

export function run(x: Exec): void {
  while (!x.halted && x.stack.length > 0) {
    if (livingPlayers(combatOf(x.s)).length === 0) { x.stack = []; return; }
    runOne(x);
  }
}
/** Exécute la prochaine tâche et pose ses suites sur la pile. */
export function runOne(x: Exec): void {
  const frame = x.stack.pop();
  if (!frame) return;
  let choice: PendingOpening | undefined;
  switch (frame.t) {
    case 'fx': {
      const [first, ...rest] = frame.fx;
      if (first && unitById(combatOf(x.s), frame.c.actor)?.alive) {
        if (rest.length > 0) x.stack.push({ t: 'fx', fx: rest, c: frame.c });
        choice = apply(x, first, frame.c);
      }
      break;
    }
    case 'repeat':
      if (frame.left > 1) x.stack.push({ ...frame, left: frame.left - 1 });
      x.after.push({ t: 'fx', fx: frame.fx, c: frame.c });
      break;
    case 'shells': fire(x, frame); break;
    case 'trigger': trigger(x, frame); break;
    case 'hook': hook(x, frame); break;
    case 'phase': changePhase(x, frame.unit); break;
    case 'turret': { const p = seatOf(combatOf(x.s), frame.player); if (p) turretShot(x, p, frame.uid, frame.end); break; }
    case 'cardDone': cardDone(x, frame); break;
    case 'potionDone': {
      const p = tankById(combatOf(x.s), frame.c.actor);
      if (!p) break;
      notify(x, 'potionUsed', p.unit, frame.c, frame.c.targets[0]);
      tellEnemies(x, 'potionUsed', p, frame.c);
      break;
    }
    case 'picked': picked(x, frame); break;
    case 'step':
      x.budget = SAFETY.triggersPerAction; // chaque étape du tour repart avec sa marge
      runStep(x, frame);
      break;
  }
  while (x.after.length > 0) x.stack.push(x.after.pop()!);
  if (choice) suspend(x, choice);
}

/** Sous-exécution pour un joueur : ses choix éventuels n'attendent que lui. `stack` est donnée dans l'ordre d'exécution. */
export function runApart(x: Exec, playerId: string, stack: Frame[]): void {
  const sub: Exec = {
    s: x.s, ev: x.ev, owner: playerId, stack: stack.reverse(), scopes: x.scopes.map((sc) => ({ ...sc })), budget: x.budget, after: [], halted: false,
    ...(x.auto ? { auto: true } : {}),
  };
  run(sub);
  x.budget = sub.budget;
}

interface PendingOpening { seat: CombatPlayer; pick: PickSource; choice: Omit<PendingChoice, 'id' | 'resume'>; c: Ctx }

function suspend(x: Exec, { seat, pick, choice, c }: PendingOpening): void {
  const player = runPlayer(x.s, seat.playerId)!;
  x.stack.push({ t: 'picked', player: seat.playerId, pick, cards: [], c });
  const resume: Suspended = { stack: x.stack, scopes: x.scopes, owner: x.owner, budget: x.budget };
  player.pending = { id: `k${x.s.uid++}`, ...choice, resume };
  x.halted = true;
}

// ─── Déclencheurs ─────────────────────────────────────────────────────────────────────────────────
/** Prévoit les hooks `on` d'une unité, à la suite de la tâche en cours. */
export function notify(x: Exec, on: Trigger, unit: Unit, c: Ctx, target?: string, amount = 0): void {
  if (c.depth >= SAFETY.nestedTriggers || hookKeys(x.s, unit, on).length === 0) return;
  x.after.push({ t: 'trigger', on, unit: unit.id, c: { ...c, targets: target === undefined ? defaultTargets(x, unit) : [target], x: amount } });
}
/** Sans cible fournie, un ennemi vise les joueurs qu'il a annoncés. */
function defaultTargets(x: Exec, unit: Unit): string[] {
  return enemyById(combatOf(x.s), unit.id)?.targets.map(unitId) ?? [];
}

function trigger(x: Exec, f: Extract<Frame, { t: 'trigger' }>): void {
  const c = combatOf(x.s);
  const unit = unitById(c, f.unit);
  if (!unit?.alive) return;
  const seat = tankById(c, f.unit);
  if (seat && x.owner !== null && x.owner !== seat.playerId) { runApart(x, seat.playerId, [f]); return; }
  for (const key of hookKeys(x.s, unit, f.on, f.only)) x.after.push({ t: 'hook', key, on: f.on, unit: f.unit, c: f.c });
}

function hook(x: Exec, f: Extract<Frame, { t: 'hook' }>): void {
  const c = combatOf(x.s);
  const unit = unitById(c, f.unit);
  const found = unit?.alive ? findHook(x.s, unit, f.key) : undefined;
  if (!unit || !found || x.budget <= 0) return;
  if (!claimHook(readerFor(x, f.c, unit), c.turn, found, x.ev)) return;
  x.budget--;
  // Mémoire à part : les obus du hook ne changent pas l'issue lue par la carte en cours.
  x.scopes.push({ ...x.scopes[f.c.scope] });
  x.after.push({ t: 'fx', fx: found.hook.do, c: { ...f.c, actor: f.unit, scope: x.scopes.length - 1, depth: f.c.depth + 1, source: found.source } });
}

/** Lecteur de valeurs pour un contexte ; `target` remplace la première cible. */
export function readerFor(x: Exec, c: Ctx, actor: Unit, target?: Unit): Reader {
  const first = c.targets[0];
  return { s: x.s, actor, target: target ?? (first === undefined ? undefined : unitById(combatOf(x.s), first)), x: c.x, scope: x.scopes[c.scope] };
}

// ─── Destinataires ────────────────────────────────────────────────────────────────────────────────
function recipients(x: Exec, actor: Unit, c: Ctx, to: To): Unit[] {
  const cs = combatOf(x.s);
  switch (to) {
    case 'self': return actor.alive ? [actor] : [];
    case 'target': return c.targets.map((id) => unitById(cs, id)).filter((u) => u !== undefined && u.alive) as Unit[];
    case 'foes': return foesOf(cs, actor);
    case 'randomFoe': { const foe = pick(x.s, 'misc', foesOf(cs, actor)); return foe ? [foe] : []; }
    case 'allies': return alliesOf(cs, actor);
    case 'team': return actor.alive ? [actor, ...alliesOf(cs, actor)] : alliesOf(cs, actor);
  }
}

// ─── Effets ───────────────────────────────────────────────────────────────────────────────────────
/** Applique un effet. Renvoie le choix à ouvrir, s'il en demande un. */
function apply(x: Exec, fx: Effect, c: Ctx): PendingOpening | undefined {
  const cs = combatOf(x.s);
  const actor = unitById(cs, c.actor)!;
  const seat = tankById(cs, c.actor);
  /** Les compteurs `target*` lisent l'adversaire touché ; pour un effet sur son camp, la cible du contexte. */
  const val = (v: Val, to?: To, u?: Unit): number =>
    readVal(readerFor(x, c, actor, to === 'target' || to === 'foes' || to === 'randomFoe' ? u : undefined), v);
  const each = (to: To, act: (u: Unit) => void): void => { for (const u of recipients(x, actor, c, to)) if (u.alive) act(u); };
  /** Joueurs concernés par une op de cartes ou d'énergie. */
  const seats = (to: To): CombatPlayer[] => recipients(x, actor, c, to).flatMap((u) => tankById(cs, u.id) ?? []);
  const then = (effects: Effect[] | undefined, more: Partial<Ctx> = {}): void => {
    if (effects?.length) x.after.push({ t: 'fx', fx: effects, c: { ...c, ...more } });
  };
  switch (fx.op) {
    case 'shot': planShells(x, fx, c, actor); break;
    case 'damage':
      each(fx.to, (u) => {
        const raw = Math.max(0, val(fx.n, fx.to, u));
        const n = actor.side === 'enemy' && u.side === 'player' ? scale(raw, enemyDmgPcts(x.s, enemyDef(actor.def))) : raw;
        const absorbed = fx.pure ? 0 : Math.min(u.plating, n);
        const loss = Math.min(u.hp, n - absorbed);
        if (n === 0) return;
        u.plating -= absorbed;
        x.ev.push({ e: 'damage', unit: u.id, n: loss, absorbed, source: u.id === actor.id ? 'self' : 'direct' });
        u.hp -= loss;
        hurt(x, u, loss, c);
      });
      break;
    case 'plating': each(fx.to, (u) => gainPlating(x, u, val(fx.n, fx.to, u), c)); break;
    case 'armor': each(fx.to, (u) => changeArmor(x, u, val(fx.n, fx.to, u), fx.dur, c)); break;
    case 'tear': each(fx.to, (u) => tear(x, u, val(fx.n, fx.to, u), c)); break;
    case 'status':
      each(fx.to, (u) => {
        const before = statusOf(u, fx.id);
        addStatus(x, u, fx.id, val(fx.n, fx.to, u));
        if (fx.id === 'incendie' && statusOf(u, 'incendie') > before) u.burnedBy = actor.id;
        if (fx.id === 'mine' && statusOf(u, 'mine') > before) u.minedBy = actor.id;
      });
      break;
    case 'cleanse': each(fx.to, (u) => cleanse(x, u)); break;
    case 'heal': each(fx.to, (u) => heal(x, u, val(fx.n, fx.to, u))); break;
    case 'loseHp': loseHp(x, actor, val(fx.n), 'self', c); break;
    case 'draw': for (const p of seats(fx.to ?? 'self')) draw(x, p, val(fx.n), c); break;
    case 'energy': for (const p of seats(fx.to ?? 'self')) giveEnergy(x, p, val(fx.n)); break;
    case 'parts': if (seat) giveParts(x, seat, val(fx.n)); break;
    case 'spendParts': {
      const ok = seat !== undefined && seat.parts >= fx.n;
      if (ok) giveParts(x, seat, -fx.n);
      then(ok ? fx.then : fx.else);
      break;
    }
    case 'spendAllParts': {
      const spent = seat?.parts ?? 0;
      if (seat) giveParts(x, seat, -spent);
      then(fx.then, { x: spent });
      break;
    }
    case 'addCard':
      for (const p of seats(fx.to ?? 'self')) {
        for (let i = 0; i < Math.min(fx.n ?? 1, SAFETY.repeats); i++) addCard(x, p, newCard(x.s, fx.card, fx.upgraded), fx.where);
      }
      break;
    case 'handPick': return seat && askHand(x, seat, fx, c);
    case 'pilePick': return seat && askPile(x, seat, fx, c);
    case 'discover': return seat && askDiscover(x, seat, fx, c);
    case 'stance': if (seat) enterStance(x.ev, seat, fx.is); break;
    case 'turret': if (seat) deploy(x, seat, fx.kind, fx.level === undefined ? undefined : val(fx.level), fx.n ?? 1); break;
    case 'turretGrow': if (seat) growTurrets(x, seat, val(fx.n), fx.kind, fx.times ?? false); break;
    case 'turretFire': if (seat) fireTurrets(x, seat, fx.kind); break;
    case 'detonate': each(fx.to, (u) => blowMines(x, u)); break;
    case 'power': {
      const power = { source: c.source, hook: fx.hook, state: { total: 0, turn: 0, combat: 0 } };
      if (seat) seat.powers.push(power);
      else ((actor as EnemyInPlay).powers ??= []).push(power);
      break;
    }
    case 'mod': {
      const holder: { mods?: Mods } = seat ?? (actor as EnemyInPlay);
      holder.mods = addMods(holder.mods, fx.mods);
      if (fx.mods.armor) changeArmor(x, actor, fx.mods.armor, 'combat', c);
      break;
    }
    case 'if':
      // Un ennemi qui vise plusieurs joueurs juge chacun d'eux séparément.
      if (c.targets.length > 1 && aboutTarget(fx.c)) for (const id of c.targets) x.after.push({ t: 'fx', fx: [fx], c: { ...c, targets: [id] } });
      else then(test(readerFor(x, c, actor), fx.c) ? fx.then : fx.else);
      break;
    case 'repeat': {
      const left = Math.min(val(fx.n), SAFETY.repeats);
      if (left > 0) x.after.push({ t: 'repeat', left, fx: fx.do, c });
      break;
    }
    case 'summon':
      if (actor.side !== 'enemy') break;
      for (let i = 0; i < (fx.n ?? 1) && livingEnemies(cs).length < SAFETY.livingEnemies; i++) {
        const born = spawnEnemy(x.s, fx.enemy);
        cs.enemies.push(born);
        x.ev.push({ e: 'summon', unit: born.id });
        // Pendant le tour ennemi, il annonce son action avec les autres, à la fin.
        if (cs.side === 'players') announce(x.s, born);
        notify(x, 'combatStart', born, { ...c, depth: c.depth + 1 });
      }
      break;
    case 'escape':
      if (actor.side !== 'enemy') break;
      actor.alive = false;
      x.ev.push({ e: 'escape', unit: actor.id });
      break;
  }
  return undefined;
}

function aboutTarget(cond: Cond): boolean {
  switch (cond.k) {
    case 'counter': return cond.of.startsWith('target');
    case 'targetIntent': case 'targetTouchedByAlly': return true;
    case 'not': return aboutTarget(cond.c);
    case 'all': case 'any': return cond.cs.some(aboutTarget);
    default: return false;
  }
}

/** Additionne deux jeux de modificateurs sans toucher aux originaux (ils viennent du contenu). */
export function addMods(a: Mods | undefined, b: Mods): Mods {
  const sum: Record<string, number> = { ...a };
  for (const [key, n] of Object.entries(b)) if (n !== undefined) sum[key] = (sum[key] ?? 0) + n;
  for (const flag of ['noRestHeal', 'noScrap', 'retainHand'] as const) if (sum[flag]) sum[flag] = 1;
  return sum as Mods;
}

// ─── Obus ─────────────────────────────────────────────────────────────────────────────────────────
function planShells(x: Exec, eff: ShotEffect, c: Ctx, actor: Unit): void {
  const cs = combatOf(x.s);
  const base = readVal(readerFor(x, c, actor), eff.hits ?? 1);
  if (base <= 0) return;
  const hits = Math.min(base + (eff.ammo === 'mg' ? statusOf(actor, 'cadence') : 0), SAFETY.repeats);
  const to = eff.to ?? 'target';
  let plan;
  if (to === 'randomFoe') plan = [{ target: null, hits }];
  else if (to === 'target') plan = c.targets.map((target) => ({ target, hits }));
  else plan = Array.from({ length: hits }, () => foesOf(cs, actor).map((f) => ({ target: f.id, hits: 1, strict: true }))).flat();
  if (plan.length > 0) x.after.push({ t: 'shells', eff, plan, c });
}

/** Cible du prochain obus. Un joueur se reporte sur le voisin annoncé ; un ennemi, sur un joueur qu'il ne visait pas. */
export function shellTarget(x: Exec, f: Extract<Frame, { t: 'shells' }>, actor: Unit): Unit | undefined {
  const cs = combatOf(x.s);
  const salvo = f.plan[0]!;
  if (salvo.target === null) return pick(x.s, 'misc', foesOf(cs, actor));
  const aimed = unitById(cs, salvo.target);
  if (aimed && aimed.side === actor.side) return undefined; // un obus ne vise jamais son propre camp
  if (aimed?.alive) return aimed;
  if (salvo.strict) return undefined;
  if (actor.side === 'player') return aimed && neighbourOf(cs, aimed);
  const other = pick(x.s, 'ai', foesOf(cs, actor).filter((u) => !f.plan.some((p) => p.target === u.id) && !f.c.targets.includes(u.id)));
  if (other) salvo.target = other.id;
  return other;
}

/** Tire un obus de la salve : tous ses impacts d'un bloc, puis les déclencheurs, puis l'obus suivant. */
function fire(x: Exec, f: Extract<Frame, { t: 'shells' }>): void {
  const actor = unitById(combatOf(x.s), f.c.actor);
  const salvo = f.plan[0];
  if (!actor?.alive || !salvo) return;
  const target = shellTarget(x, f, actor);
  // Sans cible de repli, le reste de cette salve est perdu ; les autres salves continuent.
  const plan = target && salvo.hits > 1 ? [{ ...salvo, hits: salvo.hits - 1 }, ...f.plan.slice(1)] : f.plan.slice(1);
  if (plan.length > 0) x.stack.push({ ...f, plan });
  if (target) fly(x, f.eff, f.c, actor, target);
}

function fly(x: Exec, eff: ShotEffect, c: Ctx, actor: Unit, target: Unit): void {
  const cs = combatOf(x.s);
  let shell = loadShell(readerFor(x, c, actor, target), eff, c.turret !== undefined);
  const segments: ShotSegment[] = [];
  x.ev.push({ e: 'shot', shooter: actor.id, segments, ...(c.turret !== undefined ? { turret: c.turret } : {}) });
  const aimed = statusOf(actor, 'visee');
  if (aimed > 0 && c.turret === undefined) { setStatus(actor, 'visee', 0); x.ev.push({ e: 'status', unit: actor.id, id: 'visee', n: -aimed }); }

  let hop: ReturnType<typeof nextHop> = { shell, from: actor.id, target, why: 'aimed' };
  while (hop && segments.length < SAFETY.segmentsPerShell) {
    shell = hop.shell;
    const shooter = unitById(cs, shell.shooter)!;
    const hit = aim(x.s, shell, hop.from, hop.target, hop.why);
    const pierced = chance(x.s, 'shot', hit.chance);
    const torn = strike(x.s, shell, hit, pierced);
    const u = hit.target, blow = pierced ? hit : hit.graze;
    segments.push({
      from: hit.from, to: u.id, facing: hit.facing, pen: hit.pen, armor: hit.armor, chance: hit.chance, result: pierced ? 'pierce' : 'ricochet',
      dmg: blow?.loss ?? 0, absorbed: blow?.absorbed ?? 0, kill: !u.alive, why: hit.why, ...(hit.crossfire ? { crossfire: true } : {}),
      ...(shell.ammo !== 'ap' ? { ammo: shell.ammo } : {}), ...(pierced && hit.over > 0 ? { over: hit.over } : {}),
    });
    if (hit.why === 'aimed') x.scopes[c.scope]!.last = pierced ? 'pierce' : 'ricochet';
    afterImpact(x, eff, c, shooter, hit.target, { pierced, torn, crossfire: hit.crossfire, loss: blow?.loss ?? 0, returned: shell.returned, ammo: shell.ammo });
    hop = nextHop(x.s, shell, hit, pierced);
  }
}

interface Outcome { pierced: boolean; torn: number; crossfire: boolean; loss: number; returned: boolean; ammo: Ammo }

/** Statistiques, événements et déclencheurs d'un impact. L'état de la cible est déjà à jour. */
function afterImpact(x: Exec, eff: ShotEffect, c: Ctx, shooter: Unit, u: Unit, o: Outcome): void {
  const cs = combatOf(x.s);
  const seat = tankById(cs, shooter.id);
  const mine: Ctx = { ...c, actor: shooter.id, targets: [u.id] };
  // Un obus renvoyé n'est plus celui de la carte ou de l'action : ses effets « par impact » ne s'appliquent pas.
  const own = (effects: Effect[] | undefined): void => {
    if (effects?.length && !o.returned) x.after.push({ t: 'fx', fx: effects, c: mine });
  };
  if (seat) {
    const stats = runPlayer(x.s, seat.playerId)!.stats;
    tally(seat, o.pierced ? 'piercesThisTurn' : 'ricochetsThisTurn', 1);
    tally(seat, o.pierced ? 'piercesThisCombat' : 'ricochetsThisCombat', 1);
    if (o.pierced) stats.pierces++; else stats.ricochets++;
    stats.bestHit = Math.max(stats.bestHit, o.loss);
    if (o.crossfire) { stats.crossfires++; notify(x, 'crossfire', shooter, c, u.id); }
  }
  if (o.torn > 0) torn(x, u, o.torn, o.pierced ? 'tear' : 'wear', mine);
  if (seat && u.side === 'enemy' && u.alive) {
    // L'Incendiaire compte les Brèches déjà ouvertes, puis ajoute la sienne.
    if (o.ammo === 'fire') { addStatus(x, u, 'incendie', AMMO.fire.burn + (o.pierced ? statusOf(u, 'breche') : 0)); u.burnedBy = shooter.id; }
    if (o.pierced && o.ammo !== 'mg') addStatus(x, u, 'breche', o.ammo === 'heat' ? AMMO.heat.breaches : 1);
  }
  if (o.pierced) {
    own(eff.onPierce);
    notify(x, 'pierce', shooter, c, u.id);
    if (u.alive) notify(x, 'pierced', u, c, shooter.id);
    const spikes = statusOf(u, 'reactif');
    hurt(x, u, o.loss, mine, () => own(eff.onKill));
    if (spikes > 0 && !o.returned) loseHp(x, shooter, spikes, 'reactif', { ...c, actor: u.id });
  } else {
    own(eff.onRicochet);
    if (o.loss > 0) hurt(x, u, o.loss, mine, () => own(eff.onKill));
    notify(x, 'ricochet', shooter, c, u.id);
    notify(x, 'deflect', u, c, shooter.id);
  }
}

// ─── PV ───────────────────────────────────────────────────────────────────────────────────────────
/** Suites d'une perte de PV déjà retirée : statistiques, mort, changement de phase. `c.actor` en est l'auteur. */
function hurt(x: Exec, u: Unit, loss: number, c: Ctx, onKill?: () => void): void {
  const cs = combatOf(x.s);
  const author = unitById(cs, c.actor);
  const rival = author !== undefined && author.side !== u.side;
  const seat = tankById(cs, u.id);
  if (seat) runPlayer(x.s, seat.playerId)!.stats.dmgTaken += loss;
  else if (rival) runPlayer(x.s, tankById(cs, author.id)!.playerId)!.stats.dmgDealt += loss;
  if (u.hp > 0) {
    if (loss > 0) {
      notify(x, 'hpLost', u, c, rival ? author.id : undefined, loss);
      if (u.side === 'enemy') x.after.push({ t: 'phase', unit: u.id });
    }
    return;
  }
  u.hp = 0;
  u.alive = false;
  u.plating = 0;
  x.ev.push({ e: 'death', unit: u.id });
  if (seat) abandonChoice(x.s, seat.playerId);
  if (rival) {
    if (author.side === 'player') runPlayer(x.s, tankById(cs, author.id)!.playerId)!.stats.kills++;
    onKill?.();
    notify(x, 'kill', author, c, u.id);
  }
  for (const ally of alliesOf(cs, u)) notify(x, 'allyDown', ally, c, u.id);
}
/** Un tank détruit ne choisit plus rien ; le déroulé du tour, lui, doit continuer. */
function abandonChoice(s: RunState, playerId: string): void {
  const player = runPlayer(s, playerId)!;
  if (player.pending && (player.pending.resume as Suspended | undefined)?.owner !== null) delete player.pending;
}

export function loseHp(x: Exec, u: Unit, n: number, source: 'incendie' | 'reactif' | 'self', c: Ctx): void {
  if (!u.alive || n <= 0) return;
  const loss = Math.min(u.hp, n);
  u.hp -= loss;
  x.ev.push({ e: 'damage', unit: u.id, n: loss, absorbed: 0, source });
  hurt(x, u, loss, c);
}
export function heal(x: Exec, u: Unit, n: number): void {
  const got = Math.min(n, u.maxHp - u.hp);
  if (!u.alive || got <= 0) return;
  u.hp += got;
  x.ev.push({ e: 'heal', unit: u.id, n: got });
}

/** Les mines posées devant un ennemi explosent toutes ensemble. Elles reviennent au dernier qui en a posé. */
export function blowMines(x: Exec, u: Unit): void {
  const n = statusOf(u, 'mine');
  if (n <= 0 || !u.alive) return;
  const cs = combatOf(x.s), author = unitById(cs, u.minedBy ?? ''), seat = author && tankById(cs, author.id);
  addStatus(x, u, 'mine', -n);
  const dmg = n * Math.max(0, MINE.dmg + (author ? modOf(x.s, author, 'mineDmg') : 0)), absorbed = Math.min(u.plating, dmg), loss = Math.min(u.hp, dmg - absorbed);
  const c = newCtx(author?.id ?? u.id, 'mine', { targets: [u.id] });
  u.plating -= absorbed;
  x.ev.push({ e: 'damage', unit: u.id, n: loss, absorbed, source: 'mine' });
  u.hp -= loss;
  if (seat) tally(seat, 'minesThisCombat', n);
  if (author?.alive) notify(x, 'mine', author, c, u.id, n);
  hurt(x, u, loss, c);
}

function changePhase(x: Exec, id: string): void {
  const foe = enemyById(combatOf(x.s), id);
  const ai = foe && enemyDef(foe.def).ai;
  if (!foe?.alive || ai?.kind !== 'phases') return;
  for (;;) {
    const next = ai.phases[foe.phase + 1];
    if (!next || foe.hp * 100 >= next.belowPct * foe.maxHp) return;
    foe.phase++;
    foe.history = []; // l'action déjà annoncée reste due ; la suivante ouvre le cycle de la nouvelle phase
    x.ev.push({ e: 'phase', unit: foe.id, n: foe.phase });
    if (next.onEnter?.length) x.after.push({ t: 'fx', fx: next.onEnter, c: newCtx(foe.id, foe.def, { targets: defaultTargets(x, foe) }) });
  }
}

// ─── Renfort, blindage, altérations ───────────────────────────────────────────────────────────────
export function gainPlating(x: Exec, u: Unit, n: number, c: Ctx): void {
  if (!u.alive) return;
  const got = n > 0 ? (statusOf(u, 'dessoude') > 0 ? scale(n, [UNSOLDERED_PCT]) : n) : Math.max(n, -u.plating);
  if (got === 0) return;
  u.plating += got;
  x.ev.push({ e: 'plating', unit: u.id, n: got });
  if (got > 0) notify(x, 'platingGained', u, c, undefined, got);
}

export function changeArmor(x: Exec, u: Unit, n: number, dur: 'turn' | 'combat', c: Ctx): void {
  if (n < 0) { tear(x, u, -n, c, dur === 'turn'); return; }
  if (n === 0 || !u.alive) return;
  u.armor += n;
  if (dur === 'turn') u.tempArmor += n;
  x.ev.push({ e: 'armor', unit: u.id, n, reason: 'effect' });
}

/** Arrache du blindage. `temporary` : il revient au début du prochain tour de la cible. */
function tear(x: Exec, u: Unit, n: number, c: Ctx, temporary = false): void {
  const got = strip(u, n);
  if (got === 0) return;
  if (temporary) u.tempArmor -= got;
  const author = unitById(combatOf(x.s), c.actor);
  torn(x, u, got, author && author.side !== u.side ? 'tear' : 'effect', c);
}
/** Suites de n points déjà retirés : événement, compteurs, Pièces des Démonteurs, déclencheur `tear`. */
function torn(x: Exec, u: Unit, n: number, reason: 'wear' | 'tear' | 'effect', c: Ctx): void {
  const cs = combatOf(x.s);
  x.ev.push({ e: 'armor', unit: u.id, n: -n, reason });
  const author = unitById(cs, c.actor);
  if (!author || author.side === u.side) return;
  const seat = tankById(cs, author.id);
  if (seat) {
    tally(seat, 'tornThisTurn', n);
    tally(seat, 'tornThisCombat', n);
    runPlayer(x.s, seat.playerId)!.stats.torn += n;
    for (const p of livingPlayers(cs)) giveParts(x, p, salvageParts(p, n));
  }
  notify(x, 'tear', author, c, u.id, n);
}
export function tally(seat: CombatPlayer, key: keyof CombatPlayer['counters'], n: number): void {
  seat.counters[key] = (seat.counters[key] ?? 0) + n;
}

/** Altérations à valeur qui peuvent devenir un malus, et donc passer sous zéro. */
const SIGNED: readonly StatusId[] = ['puissance', 'calibrage'];

function setStatus(u: Unit, id: StatusId, n: number): void {
  if (n === 0) delete u.statuses[id];
  else u.statuses[id] = n;
}
export function addStatus(x: Exec, u: Unit, id: StatusId, n: number): void {
  if (!u.alive || n === 0) return;
  const before = statusOf(u, id);
  if (n > 0 && isDebuff(id) && !isMark(id) && statusOf(u, 'vernis') > 0) {
    x.ev.push({ e: 'blockedByVernis', unit: u.id, id });
    addStatus(x, u, 'vernis', -1);
    return;
  }
  const after = SIGNED.includes(id) ? before + n : Math.max(0, before + n);
  if (after === before) return;
  setStatus(u, id, after);
  x.ev.push({ e: 'status', unit: u.id, id, n: after - before });
}
function cleanse(x: Exec, u: Unit): void {
  for (const id of STATUS_IDS) {
    const n = statusOf(u, id);
    if ((n > 0 && isDebuff(id) && !isMark(id)) || n < 0) addStatus(x, u, id, -n);
  }
}

// ─── Énergie, Pièces, cartes ──────────────────────────────────────────────────────────────────────
/** Vrai quand le joueur ne peut plus rien jouer ce tour : ce qu'il reçoit vaut pour le tour suivant. */
const tooLate = (x: Exec): boolean => x.owner === null;

/** Hors de sa phase d'action, l'énergie est mise de côté dans `counters.energy` pour le tour suivant. */
function giveEnergy(x: Exec, p: CombatPlayer, n: number): void {
  if (tooLate(x)) { if (n !== 0) { tally(p, 'energy', n); x.ev.push({ e: 'energy', player: p.playerId, n }); } return; }
  const got = Math.max(n, -p.energy);
  if (got === 0) return;
  p.energy += got;
  x.ev.push({ e: 'energy', player: p.playerId, n: got });
}
function giveParts(x: Exec, p: CombatPlayer, n: number): void {
  if (n === 0) return;
  p.parts += n;
  x.ev.push({ e: 'parts', player: p.playerId, n });
}

export const newCard = (s: RunState, id: string, up = false): CardInst => ({ uid: `c${s.uid++}`, id, up: up && cardDef(id).up !== undefined });
export const handLimit = (x: Exec, p: CombatPlayer): number => Math.max(1, PLAYER.maxHand + modOf(x.s, p.unit, 'maxHand'));

/** Pioche. Le dessus de la pioche est la fin du tableau. Une pioche négative, ou donnée en fin de tour, vaut pour le tour suivant. */
export function draw(x: Exec, p: CombatPlayer, n: number, c: Ctx): void {
  if (!p.unit.alive || n === 0) return;
  if (n < 0 || (tooLate(x) && combatOf(x.s).side === 'players')) { tally(p, 'draw', n); return; }
  let got = 0;
  while (got < n && p.hand.length < handLimit(x, p)) {
    if (p.draw.length === 0) {
      if (p.discard.length === 0) break;
      p.draw = shuffle(x.s, 'shuffle', p.discard);
      p.discard = [];
      notify(x, 'shuffled', p.unit, c);
    }
    p.hand.push(p.draw.pop()!);
    got++;
  }
  if (got > 0) x.ev.push({ e: 'draw', player: p.playerId, n: got });
}
/** Range une carte ; une main pleine l'envoie à la défausse. */
function addCard(x: Exec, p: CombatPlayer, card: CardInst, where: 'hand' | 'draw' | 'discard'): void {
  const to = where === 'hand' && p.hand.length >= handLimit(x, p) ? 'discard' : where;
  if (to === 'draw') p.draw.splice(int(x.s, 'shuffle', 0, p.draw.length), 0, card);
  else p[to].push(card);
  x.ev.push({ e: 'cardAdded', player: p.playerId, card: { ...card }, where: to });
}
/** Carte telle qu'elle rejoint une pile : sans ses surcharges du tour. */
export function settled(card: CardInst): CardInst {
  const { costThisTurn: _cout, retainOnce: _garde, ...rest } = card;
  return rest;
}
export function exhaustCard(x: Exec, p: CombatPlayer, card: CardInst, c: Ctx): void {
  p.exhaust.push(settled(card));
  x.ev.push({ e: 'exhaust', player: p.playerId, card: { ...card } });
  notify(x, 'exhausted', p.unit, c);
  tellEnemies(x, 'exhausted', p, c);
}
/** Un ennemi peut réagir aux gestes des joueurs : `target` est alors le joueur. */
export function tellEnemies(x: Exec, on: 'cardPlayed' | 'exhausted' | 'potionUsed', p: CombatPlayer, c: Ctx): void {
  for (const e of livingEnemies(combatOf(x.s))) notify(x, on, e, c, p.unit.id);
}

/** La carte jouée a fait son effet : elle rejoint sa pile, puis viennent les hooks `cardPlayed` présents quand elle a été jouée. */
function cardDone(x: Exec, f: Extract<Frame, { t: 'cardDone' }>): void {
  const p = tankById(combatOf(x.s), f.c.actor);
  if (!p) return;
  if (f.exhaust) exhaustCard(x, p, f.card, f.c);
  else if (f.type !== 'system') p.discard.push(settled(f.card));
  for (const key of f.hooks) x.after.push({ t: 'hook', key, on: 'cardPlayed', unit: p.unit.id, c: f.c });
  tellEnemies(x, 'cardPlayed', p, f.c);
}

// ─── Choix de cartes ──────────────────────────────────────────────────────────────────────────────
/** Ouvre un choix, ou le règle tout de suite s'il n'y a rien à décider ou personne pour répondre. */
function ask(
  x: Exec, p: CombatPlayer, c: Ctx, pickInfo: PickSource, options: CardInst[], n: number, random: boolean, shown: Pick<PendingChoice, 'kind' | 'action' | 'from'>,
): PendingOpening | undefined {
  const count = Math.min(n, options.length);
  if (count <= 0) return undefined;
  const busy = runPlayer(x.s, p.playerId)?.pending !== undefined || x.auto === true;
  const settledFight = livingEnemies(combatOf(x.s)).length === 0;
  if (random || busy || settledFight || (count === options.length && pickInfo.from !== 'discover')) {
    const cards = random || busy || settledFight ? shuffle(x.s, 'misc', options).slice(0, count) : options;
    x.after.push({ t: 'picked', player: p.playerId, pick: pickInfo, cards, c });
    return undefined;
  }
  return { seat: p, pick: pickInfo, choice: { ...shown, options: options.map((o) => ({ ...o })), min: count, max: count }, c };
}

function askHand(x: Exec, p: CombatPlayer, fx: Extract<Effect, { op: 'handPick' }>, c: Ctx): PendingOpening | undefined {
  const fits = (card: CardInst): boolean => {
    if (fx.action === 'upgrade') return isUpgradable(card);
    if (fx.action === 'retain') return !card.retainOnce && !cardBody(card).retain;
    if (fx.action === 'free') { const cost = costOf(card); return cost === 'X' || (typeof cost === 'number' && cost > 0); }
    return true;
  };
  return ask(x, p, c, { from: 'hand', action: fx.action }, p.hand.filter(fits), fx.n, fx.random ?? false, { kind: 'hand', action: fx.action });
}
function askPile(x: Exec, p: CombatPlayer, fx: Extract<Effect, { op: 'pilePick' }>, c: Ctx): PendingOpening | undefined {
  // Triées : l'ordre de la pioche reste secret.
  const options = p[fx.from].filter((card) => fx.type === undefined || cardDef(card.id).type === fx.type)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : Number(a.up) - Number(b.up) || (a.uid < b.uid ? -1 : 1)));
  return ask(x, p, c, { from: 'pile', pile: fx.from }, options, fx.n, false, { kind: 'pile', action: 'take', from: fx.from });
}
function askDiscover(x: Exec, p: CombatPlayer, fx: Extract<Effect, { op: 'discover' }>, c: Ctx): PendingOpening | undefined {
  const special = fx.pool === 'malus' || fx.pool === 'token', locked = x.s.players.find((r) => r.id === p.playerId)?.locked;
  const pool = Object.values(CARDS).filter((d) => d.pool === fx.pool && (fx.type === undefined || d.type === fx.type)
    && (special || (d.rarity !== 'starter' && d.rarity !== 'special')) && !(d.coopOnly && x.s.players.length === 1) && !locked?.includes(d.id));
  const options = shuffle(x.s, 'misc', pool).slice(0, 3).map((d) => newCard(x.s, d.id));
  return ask(x, p, c, { from: 'discover', free: fx.free ?? false }, options, 1, false, { kind: 'discover', action: 'take' });
}

/** Applique un choix rendu (ou tiré au sort). Les cartes sont retrouvées par uid : la pile a pu passer par du JSON. */
function picked(x: Exec, f: Extract<Frame, { t: 'picked' }>): void {
  const p = seatOf(combatOf(x.s), f.player);
  if (!p?.unit.alive) return;
  const take = (from: 'hand' | 'draw' | 'discard' | 'exhaust', uid: string): CardInst | undefined => {
    const i = p[from].findIndex((card) => card.uid === uid);
    return i < 0 ? undefined : p[from].splice(i, 1)[0];
  };
  for (const chosen of f.cards) {
    const { pick: how } = f;
    if (how.from === 'discover') {
      addCard(x, p, { ...chosen, ...(how.free ? { costThisTurn: 0 } : {}) }, 'hand');
      continue;
    }
    if (how.from === 'pile') {
      if (p.hand.length >= handLimit(x, p)) break;
      const card = take(how.pile, chosen.uid);
      if (card) p.hand.push(card);
      continue;
    }
    if (how.action === 'exhaust' || how.action === 'discard' || how.action === 'toDrawTop') {
      const card = take('hand', chosen.uid);
      if (!card) continue;
      if (how.action === 'exhaust') exhaustCard(x, p, card, f.c);
      else p[how.action === 'discard' ? 'discard' : 'draw'].push(settled(card));
      continue;
    }
    const card = p.hand.find((h) => h.uid === chosen.uid);
    if (!card) continue;
    if (how.action === 'upgrade') card.up = true;
    else if (how.action === 'retain') card.retainOnce = true;
    else if (how.action === 'free') card.costThisTurn = 0;
    else addCard(x, p, { ...card, uid: newCard(x.s, card.id).uid }, 'hand');
  }
}
