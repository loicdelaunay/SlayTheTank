/** Tourelles d'un joueur (SPEC § 3.5) : posées par des cartes, elles tirent seules à la fin du tour et gagnent en puissance. */
import type { CombatPlayer, Effect, TurretInst, TurretKind } from './types.ts';
import type { Exec } from './combat-types.ts';
import { TURRET } from './balance.ts';
import { newCtx } from './effects.ts';

export const TURRET_KINDS: readonly TurretKind[] = ['gatling', 'mortier', 'chalumeau', 'treuil'];
/** Ce qu'une tourelle fait à chaque tir, selon son niveau. */
export function turretEffect(kind: TurretKind, level: number): Effect {
  switch (kind) {
    case 'gatling': return { op: 'shot', dmg: TURRET.gatling.dmg, pen: TURRET.gatling.pen, ammo: 'mg', hits: level, to: 'randomFoe' };
    case 'mortier': return { op: 'shot', dmg: level, pen: TURRET.mortier.pen, ammo: 'he', to: 'randomFoe' };
    case 'chalumeau': return { op: 'status', id: 'incendie', n: level, to: 'randomFoe' };
    case 'treuil': return { op: 'plating', n: level, to: 'self' };
  }
}
const tell = (x: Exec, p: CombatPlayer, t: TurretInst, what: 'deploy' | 'grow' | 'fire'): void => {
  x.ev.push({ e: 'turret', player: p.playerId, uid: t.uid, kind: t.kind, level: t.level, what });
};

/** Pose n tourelles. Les places prises, la nouvelle est montée sur la plus faible du même genre, ou à défaut sur la plus faible. */
export function deploy(x: Exec, p: CombatPlayer, kind: TurretKind, level: number = TURRET[kind].level, n = 1): void {
  for (let i = 0; i < n; i++) {
    if (p.turrets.length < TURRET.slots) {
      const t: TurretInst = { uid: `t${x.s.uid++}`, kind, level };
      p.turrets.push(t);
      tell(x, p, t, 'deploy');
      continue;
    }
    const same = p.turrets.filter((t) => t.kind === kind), weakest = (same.length > 0 ? same : p.turrets).reduce((a, b) => (b.level < a.level ? b : a));
    weakest.level += level;
    tell(x, p, weakest, 'grow');
  }
}
export function growTurrets(x: Exec, p: CombatPlayer, n: number, kind?: TurretKind, times = false): void {
  for (const t of p.turrets) {
    if (kind && t.kind !== kind) continue;
    const next = times ? t.level * n : t.level + n;
    if (next === t.level) continue;
    t.level = next;
    tell(x, p, t, 'grow');
  }
}
/** Chaque tourelle tire, dans l'ordre de pose. `end` : tir de fin de tour, après lequel elles progressent. */
export function fireTurrets(x: Exec, p: CombatPlayer, kind?: TurretKind, end = false): void {
  for (const t of p.turrets) {
    if (kind && t.kind !== kind) continue;
    x.after.push({ t: 'turret', player: p.playerId, uid: t.uid, end });
  }
}
/** Une tourelle tire : son effet part avec le niveau qu'elle a à cet instant. */
export function turretShot(x: Exec, p: CombatPlayer, uid: string, end: boolean): void {
  const t = p.turrets.find((o) => o.uid === uid);
  if (!t || !p.unit.alive) return;
  tell(x, p, t, 'fire');
  x.after.push({ t: 'fx', fx: [turretEffect(t.kind, t.level)], c: newCtx(p.unit.id, `turret-${t.kind}`, { turret: t.uid }) });
  if (end) t.level += TURRET[t.kind].grow;
}
