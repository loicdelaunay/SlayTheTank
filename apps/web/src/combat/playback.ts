/** Valeurs affichées pendant l'animation : elles suivent les événements, puis sont recalées sur l'état qui fait foi. */
import type { GameEvent, RunView, ShotSegment, StatusId, TurretInst, Unit } from '@angle-mort/engine';

export interface UnitDisp { hp: number; maxHp: number; plating: number; armor: number; statuses: Partial<Record<StatusId, number>>; alive: boolean; move?: string; targets?: string[]; turrets?: readonly TurretInst[] }
export type Disp = Record<string, UnitDisp>;

const one = (u: Unit): UnitDisp => ({ hp: u.hp, maxHp: u.maxHp, plating: u.plating, armor: u.armor, statuses: u.statuses, alive: u.alive });
export function dispOf(view: RunView): Disp {
  const d: Disp = {};
  for (const p of view.combat?.players ?? []) d[p.unit.id] = { ...one(p.unit), turrets: p.turrets };
  for (const e of view.combat?.enemies ?? []) d[e.id] = { ...one(e), move: e.move, targets: e.targets };
  return d;
}

export interface Impact extends ShotSegment { wear: number }
export type Beat = Exclude<GameEvent, { e: 'shot' }> | { e: 'shot'; shooter: string; segments: Impact[]; turret?: string };

/** Rattache à chaque impact l'usure ou l'arrachage qui le suit, pour les montrer au moment du choc. */
export function toBeats(events: readonly GameEvent[]): Beat[] {
  const out: Beat[] = [];
  const used = new Set<number>();
  events.forEach((ev, i) => {
    if (used.has(i)) return;
    if (ev.e !== 'shot') { out.push(ev); return; }
    const segments = ev.segments.map((seg): Impact => {
      const reason = seg.result === 'ricochet' ? 'wear' : 'tear';
      for (let k = i + 1; k < events.length; k++) {
        const next = events[k]!;
        if (next.e === 'shot' || next.e === 'cardPlayed' || next.e === 'enemyMove' || next.e === 'turnStart') break;
        if (!used.has(k) && next.e === 'armor' && next.unit === seg.to && next.reason === reason) { used.add(k); return { ...seg, wear: next.n }; }
      }
      return { ...seg, wear: 0 };
    });
    out.push({ ...ev, segments });
  });
  return out;
}

/** Qui l'action annoncée en `i` va viser avec son premier obus, pour montrer la ligne de tir avant le départ. */
export function aimOf(beats: readonly Beat[], i: number): string | null {
  const move = beats[i];
  if (move?.e !== 'enemyMove') return null;
  for (const ev of beats.slice(i + 1)) {
    if (ev.e === 'enemyMove' || ev.e === 'turnStart') return null;
    if (ev.e === 'shot' && ev.shooter === move.unit) return ev.segments[0]?.to ?? null;
  }
  return null;
}

const patch = (d: Disp, id: string, f: (u: UnitDisp) => Partial<UnitDisp>): Disp => {
  const u = d[id];
  return u ? { ...d, [id]: { ...u, ...f(u) } } : d;
};
export const applyImpact = (d: Disp, s: Impact): Disp =>
  patch(d, s.to, (u) => ({ hp: Math.max(0, u.hp - s.dmg), plating: Math.max(0, u.plating - s.absorbed), armor: Math.max(0, u.armor + s.wear) }));

/** Effet d'un événement sur l'affichage. Les tirs passent par applyImpact, segment par segment. */
export function applyBeat(d: Disp, ev: Beat, after: RunView): Disp {
  switch (ev.e) {
    case 'shot': return ev.segments.reduce(applyImpact, d);
    case 'damage': return patch(d, ev.unit, (u) => ({ hp: Math.max(0, u.hp - ev.n), plating: Math.max(0, u.plating - ev.absorbed) }));
    case 'heal': return patch(d, ev.unit, (u) => ({ hp: Math.min(u.maxHp, u.hp + ev.n) }));
    case 'plating': return patch(d, ev.unit, (u) => ({ plating: Math.max(0, u.plating + ev.n) }));
    case 'armor': return patch(d, ev.unit, (u) => ({ armor: Math.max(0, u.armor + ev.n) }));
    case 'status': return patch(d, ev.unit, (u) => ({ statuses: { ...u.statuses, [ev.id]: Math.max(0, (u.statuses[ev.id] ?? 0) + ev.n) } }));
    case 'turret': return patch(d, `p:${ev.player}`, (u) => {
      const list = u.turrets ?? [], known = list.some((x) => x.uid === ev.uid), now: TurretInst = { uid: ev.uid, kind: ev.kind, level: ev.level };
      return { turrets: known ? list.map((x) => (x.uid === ev.uid ? now : x)) : [...list, now] };
    });
    case 'death': case 'escape': return patch(d, ev.unit, () => ({ hp: ev.e === 'death' ? 0 : 1, alive: false }));
    case 'summon': { const u = dispOf(after)[ev.unit]; return u ? { ...d, [ev.unit]: { ...u, hp: u.maxHp, alive: true } } : d; }
    case 'turnStart': {
      if (ev.side !== 'players') return d;
      const next = dispOf(after), out: Disp = { ...d };
      for (const [id, u] of Object.entries(next)) if (u.move !== undefined && out[id]) out[id] = { ...out[id], move: u.move, ...(u.targets && { targets: u.targets }) };
      return out;
    }
    default: return d;
  }
}
