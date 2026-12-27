import { useMemo } from 'react';
import { SHOT, type ShotPreview } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';
import { pickSegments, placeChips, shellsEach, type Rect } from './chips.ts';
import type { Point } from './fx.ts';

export interface PreviewNode { seg: ShotPreview['segments'][number]; from: string; loop: boolean }

/** Segments prévus, avec leur point de départ. `loop` : l'obus revient sur la cible dont il part. */
export const linkSegments = (preview: Pick<ShotPreview, 'segments'>): PreviewNode[] =>
  preview.segments.map((seg) => ({ seg, from: seg.from, loop: seg.from === seg.to }));

/** Trajectoire prévue : un trait par segment, une étiquette numérotée par impact. */
export function Trajectory({ preview, shooter, pointOf, plates, width, height, compact }: {
  preview: ShotPreview; shooter: string; pointOf: (id: string, at: 'muzzle' | 'hit' | 'mid') => Point | null; width: number; height: number; compact: boolean;
  /** Zones du terrain que les étiquettes ne doivent pas cacher. */
  plates: () => Rect[];
}) {
  const { t } = useI18n();
  const nodes = useMemo(() => {
    const seen = new Map<string, number>();
    return linkSegments({ segments: pickSegments(preview.segments) }).map((n) => {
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

  const cw = compact ? 116 : 188, ch = compact ? 44 : 66, each = shellsEach(preview);
  const chips = useMemo(() => placeChips(nodes.map((n) => n.b), { w: cw, h: ch }, { w: width, h: height }, plates()), [nodes, cw, ch, width, height, plates]);
  return (
    <div className="traj" aria-hidden="true">
      <svg width={width} height={height}>
        <defs><marker id="traj-tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4.200" markerHeight="4.200" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#d43f12" stroke="#f3f8f5" strokeWidth="1" /></marker></defs>
        {nodes.map((n, i) => (
          <g key={i} opacity={Math.max(0.45, n.seg.reach / 100)}>
            <path d={n.d} className="traj-under" /><path d={n.d} className={`traj-line traj-${n.seg.why}`} markerEnd="url(#traj-tip)" />
          </g>
        ))}
        {nodes.map((n, i) => <circle key={i} cx={n.b.x} cy={n.b.y} r="5" fill="#0b2c38" stroke="#f3f8f5" strokeWidth="2" />)}
      </svg>
      {nodes.map((n, i) => (
        <div key={i} data-why={n.seg.why} className={`chip sheet ${n.seg.chance === 100 ? 'chip-good' : n.seg.chance === 0 ? 'chip-bad' : 'chip-risk'} ${compact ? 'chip-compact' : ''}`} style={{ left: chips[i]!.x, top: chips[i]!.y, width: cw }}>
          {nodes.length > 1 && <span className="chip-n">{i + 1}</span>}
          <b className="chip-pct">{n.seg.chance}{compact ? '%' : '\u00a0%'}</b>
          <span className="chip-dmg"><Icon name="dmg" size="1.1em" />{each > 1 && n.seg.why === 'aimed' ? `${n.seg.dmg}×${each}` : n.seg.dmg}</span>
          <span className="chip-arm"><Icon name={n.seg.facing === 'flank' ? 'flank' : 'armor'} size="1em" /><b>{n.seg.pen}</b>/{n.seg.armor}{'\u00a0'}mm{!compact && n.seg.facing === 'flank' && ` ${t('combat.flank')}`}</span>
          {!!n.seg.over && !compact && <span className="chip-why chip-over">{t('traj.over', { n: n.seg.over * SHOT.overPct })}</span>}
          {n.seg.graze !== undefined && n.seg.chance < 100 && !compact && <span className="chip-why">{t('traj.graze', { n: n.seg.graze })}</span>}
          {n.seg.reach < 100 && compact && <span className="chip-odds"><Icon name={n.seg.why === 'through' ? 'through' : 'bounce'} size="1em" />{n.seg.reach}%</span>}
          {n.seg.reach < 100 && !compact && <span className="chip-why"><Icon name={n.seg.why === 'through' ? 'through' : 'bounce'} size="1em" />{t(n.seg.why === 'through' ? 'traj.ifPierce' : 'traj.ifBounce', { n: n.seg.reach })}</span>}
          {n.seg.crossfire && <span className="chip-cross"><Icon name="crossfire" size="1.1em" />{compact ? '' : t('traj.crossfire')}</span>}
        </div>
      ))}
      <p className={`traj-sum sheet ${compact ? 'traj-sum-compact' : ''}`}>
        {preview.shells > 1 && <>{t('traj.shells', { n: preview.shells })} {!compact && each > 1 && `${t('traj.first')} `}{preview.next && `${t('traj.next', { pen: preview.next.pen, n: preview.next.chance })} `}</>}
        <b>{t(compact ? 'traj.about' : 'traj.expected', { n: Math.round(preview.expected) })}</b>
      </p>
    </div>
  );
}
