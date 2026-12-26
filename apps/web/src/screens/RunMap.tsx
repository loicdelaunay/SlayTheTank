import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { reachable, type MapNode, type RunView } from '@angle-mort/engine';
import { Icon, type IconName } from '../art/icons.tsx';
import { hash } from '../art/svg.ts';
import { sfx } from '../audio/audio.ts';
import { SeatMark } from '../combat/UnitView.tsx';
import { useI18n } from '../i18n/index.ts';
import { act, useGame } from '../store/game.ts';
import { Key } from '../ui/optionKeys.tsx';
import { COLS, planMap } from './mapLayout.ts';

export const NODE_ICON: Record<MapNode['kind'], IconName> = { combat: 'combat', elite: 'elite', rest: 'rest', shop: 'shop', event: 'event', treasure: 'treasure', boss: 'boss' };

/** Carte de l'acte, comme un plan de montage. Horizontale sur écran large, verticale sinon. */
export function RunMap({ view, readOnly }: { view: RunView; readOnly?: boolean }) {
  const { t } = useI18n();
  const waiting = useGame((s) => s.waiting.length > 0);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 560 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { nodes } = view.map;
  const me = view.players.find((p) => p.id === view.you);
  const next = useMemo(() => new Set(view.phase === 'map' ? reachable(view.map, view.nodeId).map((n) => n.id) : []), [view]);

  const order = nodes.filter((n) => next.has(n.id)).map((n) => n.id);
  const { wide, dense, step, long, cross, pad, node, hit } = useMemo(() => planMap(size.w, size.h), [size]);
  const at = (n: MapNode): { x: number; y: number } => {
    const boss = n.kind === 'boss', h = hash(n.id), jl = boss ? 0 : dense && wide ? (n.col % 2 ? 13 : -13) : ((h % 17) - 8) * 0.9, // plan serré : une colonne sur deux décalée, les salles voisines ne se touchent plus
      jc = boss ? 0 : (((h >>> 5) % 13) - 6) * (dense ? 0.3 : 0.9);
    const a = 46 + (n.floor - 1) * step + jl + (boss ? 26 : 0), c = boss ? cross / 2 : pad + ((cross - pad * 2) * n.col) / (COLS - 1) + jc;
    return wide ? { x: a, y: c } : { x: c, y: long - a };
  };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const floor = view.floor;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const mid = 46 + Math.max(0, floor) * step;
    if (wide) el.scrollTo({ left: mid - size.w * 0.4, top: (cross - size.h) / 2 }); else el.scrollTo({ top: long - mid - size.h * 0.62 });
  }, [floor, wide, step, long, cross, size.w, size.h]);

  const votes = view.players.filter((p) => p.vote);
  const visited = new Set(view.visited);
  return (
    <div className={`map ${wide ? 'map-wide' : 'map-tall'} ${dense ? 'map-dense' : ''}`} ref={box} tabIndex={-1} style={{ '--node': `${node}px`, '--hit': `${hit}px` } as CSSProperties}>
      <div className="map-plan" style={{ width: wide ? long : '100%', height: wide ? cross : long }}>
        <svg className="map-lines" width={wide ? long : cross + 4} height={wide ? cross : long} aria-hidden="true">
          {nodes.flatMap((n) => n.next.map((id) => {
            const to = byId.get(id);
            if (!to) return null;
            const a = at(n), b = at(to), walked = visited.has(n.id) && visited.has(id), open = n.id === view.nodeId && next.has(id);
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            const d = wide ? `M${a.x} ${a.y}C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}` : `M${a.x} ${a.y}C${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}`;
            return <path key={`${n.id}>${id}`} d={d} className={walked ? 'walked' : open ? 'open' : ''} />;
          }))}
        </svg>
        <ol className="map-nodes">
          {nodes.map((n) => {
            const p = at(n), can = next.has(n.id) && !readOnly, nth = can ? order.indexOf(n.id) + 1 : undefined, here = n.id === view.nodeId, mine = me?.vote === n.id;
            const who = votes.filter((v) => v.vote === n.id);
            return (
              <li key={n.id} data-anchor={readOnly ? undefined : `n:${n.id}`} style={{ left: p.x, top: p.y } as CSSProperties} className={`node node-${n.kind} ${visited.has(n.id) ? 'done' : ''} ${here ? 'here' : ''} ${next.has(n.id) ? 'open' : ''} ${mine ? 'mine' : ''}`}>
                <button type="button" data-key={nth} disabled={!can || waiting} aria-current={here ? 'location' : undefined} aria-label={t('map.nodeAria', { kind: t(`room.${n.kind}`), n: n.floor }) + (visited.has(n.id) ? `, ${t('map.visited')}` : '')} title={t(`room.${n.kind}`)} onClick={() => { sfx('drive'); act({ t: 'vote', node: n.id }); }}>
                  <Icon name={NODE_ICON[n.kind]} size={n.kind === 'boss' ? 58 : Math.round(node * 0.62)} />
                  {can && <Key n={nth} />}
                </button>
                {who.length > 0 && view.players.length > 1 && <span className="node-votes">{who.map((v) => <SeatMark key={v.id} i={view.players.indexOf(v)} />)}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
export function MapLegend() {
  const { t } = useI18n();
  return <ul className="map-legend">{(Object.keys(NODE_ICON) as MapNode['kind'][]).map((k) => <li key={k}><Icon name={NODE_ICON[k]} size={22} />{t(`room.${k}`)}</li>)}</ul>;
}
