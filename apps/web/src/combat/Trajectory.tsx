import { useMemo } from 'react';
import type { ShotPreview } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';
import type { Point } from './fx.ts';

export interface PreviewNode { seg: ShotPreview['segments'][number]; from: string; loop: boolean }

/**
 * Le moteur renvoie un arbre aplati (branche percée puis branche ricochet). On retrouve d'où part chaque
 * segment : une traversée suit toujours son parent ; un rebond, le dernier impact dont la probabilité correspond.
 */
export function linkSegments(preview: ShotPreview, shooter: string): PreviewNode[] {
  const out: PreviewNode[] = [];
  for (const seg of preview.segments) {
    let from = shooter;
    if (seg.why === 'through') from = out.at(-1)?.seg.to ?? shooter;
    else if (seg.why !== 'aimed') {
      for (let i = out.length - 1; i >= 0; i--) {
        const s = out[i]!.seg;
        if (Math.abs((s.reach * (100 - s.chance)) / 100 - seg.reach) <= 1.5) { from = s.to; break; }
      }
      if (from === shooter) from = out.at(-1)?.seg.to ?? shooter;
    }
    out.push({ seg, from, loop: from === seg.to });
  }
  return out;
}

const MAX_CHIPS = 5;
/** Trajectoire prévue : un trait par segment, une étiquette numérotée par impact. */
export function Trajectory({ preview, shooter, pointOf, width, height, compact }: { preview: ShotPreview; shooter: string; pointOf: (id: string, at: 'muzzle' | 'hit' | 'mid') => Point | null; width: number; height: number; compact: boolean }) {
  const { t } = useI18n();
  const nodes = useMemo(() => {
    const seen = new Map<string, number>();
    return linkSegments(preview, shooter).slice(0, MAX_CHIPS).map((n) => {
      const visits = seen.get(n.seg.to) ?? 0;
      seen.set(n.seg.to, visits + 1);
      const direct = n.seg.why === 'aimed';
      const a = n.from === shooter && direct ? pointOf(shooter, 'muzzle') : pointOf(n.from, 'hit');
      const b0 = pointOf(n.seg.to, direct ? 'hit' : n.loop ? 'mid' : 'mid');
      if (!a || !b0) return null;
      const b = { x: b0.x + (direct ? 0 : visits * 14), y: b0.y + (direct ? 0 : visits * 12) };
      const d = n.loop ? `M${a.x} ${a.y}C${a.x - 70} ${a.y - 96} ${b.x + 60} ${b.y - 110} ${b.x} ${b.y}` : `M${a.x} ${a.y}L${b.x} ${b.y}`;
      return { ...n, a, b, d };
    }).filter((n) => n !== null);
  }, [preview, shooter, pointOf]);

  // Étiquettes : au plus près de l'impact, décalées pour ne pas se recouvrir.
  const cw = compact ? 92 : 140, ch = compact ? 42 : 58;
  const placed: { x: number; y: number }[] = [];
  const chips = nodes.map((n) => {
    const x = Math.min(width - cw - 4, Math.max(4, n.b.x - cw / 2));
    let y = Math.min(height - ch - 4, Math.max(4, n.b.y + (n.seg.why === 'aimed' ? 20 : 14)));
    for (let guard = 0; guard < 8 && placed.some((o) => Math.abs(o.x - x) < cw + 4 && Math.abs(o.y - y) < ch + 4); guard++) y = y + ch * 1.05 > height - ch ? Math.max(4, y - ch * 2.2) : y + ch * 1.05;
    placed.push({ x, y });
    return { x, y };
  });
  return (
    <div className="traj" aria-hidden="true">
      <svg width={width} height={height}>
        <defs><marker id="traj-tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.200" markerHeight="4.200" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#d9361e" stroke="#f6f5f0" strokeWidth="1" /></marker></defs>
        {nodes.map((n, i) => (
          <g key={i} opacity={Math.max(0.45, n.seg.reach / 100)}>
            <path d={n.d} className="traj-under" /><path d={n.d} className={`traj-line traj-${n.seg.why}`} markerEnd="url(#traj-tip)" />
          </g>
        ))}
        {nodes.map((n, i) => <circle key={i} cx={n.b.x} cy={n.b.y} r="5" fill="#1c1b1a" stroke="#f6f5f0" strokeWidth="2" />)}
      </svg>
      {nodes.map((n, i) => (
        <div key={i} className={`chip sheet ${n.seg.chance >= 70 ? 'chip-good' : n.seg.chance <= 30 ? 'chip-bad' : ''} ${compact ? 'chip-compact' : ''}`} style={{ left: chips[i]!.x, top: chips[i]!.y, width: cw }}>
          {nodes.length > 1 && <span className="chip-n">{i + 1}</span>}
          <b className="chip-pct">{n.seg.chance}{compact ? '%' : '\u00a0%'}</b>
          <span className="chip-dmg"><Icon name="dmg" size="1.1em" />{n.seg.dmg}</span>
          <span className="chip-arm"><Icon name={n.seg.facing === 'flank' ? 'flank' : 'armor'} size="1em" />{n.seg.armor}{!compact && ` ${t(n.seg.facing === 'flank' ? 'combat.flank' : 'combat.front')}`}</span>
          {n.seg.reach < 100 && !compact && <span className="chip-why"><Icon name={n.seg.why === 'through' ? 'through' : 'bounce'} size="1em" />{t(n.seg.why === 'through' ? 'traj.ifPierce' : 'traj.ifBounce', { n: n.seg.reach })}</span>}
          {n.seg.crossfire && <span className="chip-cross"><Icon name="crossfire" size="1.1em" />{compact ? '' : t('traj.crossfire')}</span>}
        </div>
      ))}
    </div>
  );
}
