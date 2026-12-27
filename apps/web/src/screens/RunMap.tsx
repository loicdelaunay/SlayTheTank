import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ENCOUNTERS, ENEMIES, reachable, TANKS, type MapNode, type RunView } from '@angle-mort/engine';
import { Icon, type IconName } from '../art/icons.tsx';
import { assetImage } from '../art/manifest.ts';
import { hash } from '../art/svg.ts';
import { TankSprite } from '../art/TankSprite.tsx';
import { sfx } from '../audio/audio.ts';
import { SeatMark } from '../combat/UnitView.tsx';
import { useI18n } from '../i18n/index.ts';
import { act, useGame } from '../store/game.ts';
import { motionReduced } from '../store/settings.ts';
import { Key } from '../ui/optionKeys.tsx';
import { ahead, onRoad, planMap, roadPath, spotOf, startSpot, type Spot } from './mapLayout.ts';

export const NODE_ICON: Record<MapNode['kind'], IconName> = { combat: 'combat', elite: 'elite', rest: 'rest', shop: 'shop', event: 'event', treasure: 'treasure', boss: 'boss' };
const LEGEND = ['combat', 'elite', 'event', 'rest', 'shop', 'treasure'] as const;

/** Le boss qui attend au bout de l'acte : le plus gros tank de sa rencontre. */
export const bossOf = (view: RunView) => { const all = (ENCOUNTERS[view.map.bossEncounter]?.enemies ?? []).map((id) => ENEMIES[id]).filter((e) => !!e); return all.find((e) => e.tier === 'boss') ?? all[0]; };

/** Actes dont on a déjà montré le survol d'ouverture. */
const flownOver = new Set<string>();

/** Carte de l'acte : un plateau de décor vu du ciel, à parcourir de bas en haut. */
export function RunMap({ view, readOnly }: { view: RunView; readOnly?: boolean }) {
  const { t, l } = useI18n();
  const waiting = useGame((s) => s.waiting.length > 0);
  const box = useRef<HTMLDivElement>(null), tank = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = (): void => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { nodes } = view.map;
  const me = view.players.find((p) => p.id === view.you), boss = bossOf(view);
  const plan = useMemo(() => planMap(size.w), [size.w]);
  const spots = useMemo(() => new Map(nodes.map((n) => [n.id, spotOf(n, plan, hash(n.id) % 1024)])), [nodes, plan]);
  const next = useMemo(() => new Set(view.phase === 'map' ? reachable(view.map, view.nodeId).map((n) => n.id) : []), [view]);
  const still = useMemo(() => ahead(nodes, view.nodeId), [nodes, view.nodeId]);
  const order = nodes.filter((n) => next.has(n.id)).map((n) => n.id);
  const visited = new Set(view.visited), votes = view.players.filter((p) => p.vote);
  const start = startSpot(plan), here = (view.nodeId && spots.get(view.nodeId)) || start;
  const steps = view.visited.filter((id) => spots.has(id)), from: Spot = (steps.length > 1 && spots.get(steps.at(-2)!)) || start;

  // On cadre la position du joueur aux deux tiers de la hauteur, pour voir surtout ce qui vient.
  const goal = Math.max(0, here.y - size.h * 0.7);
  useEffect(() => {
    const el = box.current;
    if (!el || !size.h) return;
    const key = `${view.act}-${nodes.length}-${nodes[0]?.id}-${nodes.map((n) => n.next.length).join('')}`;
    if (readOnly || view.nodeId !== null || flownOver.has(key) || motionReduced()) { el.scrollTop = goal; return; }
    // Ouverture d'un acte : on part du boss et on redescend jusqu'au départ. Le moindre geste reprend la main.
    flownOver.add(key);
    el.scrollTop = 0;
    let raf = 0;
    const t0 = performance.now() + 900, ms = 1500;
    const run = (now: number): void => { const k = Math.min(1, Math.max(0, (now - t0) / ms)); el.scrollTop = goal * (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2); if (k < 1) raf = requestAnimationFrame(run); };
    raf = requestAnimationFrame(run);
    const stop = (): void => cancelAnimationFrame(raf);
    const asks = ['wheel', 'pointerdown', 'keydown'] as const;
    asks.forEach((e) => addEventListener(e, stop, { passive: true }));
    return () => { stop(); asks.forEach((e) => removeEventListener(e, stop)); };
  }, [goal, size.h, view.act, readOnly]);

  // De retour d'une salle, le tank roule jusqu'à elle.
  useLayoutEffect(() => {
    if (readOnly || !size.w || view.nodeId === null || motionReduced()) return;
    tank.current?.animate(Array.from({ length: 13 }, (_, i) => { const p = onRoad(from, here, i / 12); return { translate: `${(p.x - here.x).toFixed(1)}px ${(p.y - here.y).toFixed(1)}px` }; }), { duration: 950, delay: 260, fill: 'backwards', easing: 'cubic-bezier(.45,.05,.3,1)' });
  }, [view.nodeId, size.w > 0]);

  const img = assetImage(`terrain/${view.act}`), look = TANKS[me?.tank ?? 'casemate'].look;
  return (
    <div className="map" ref={box} tabIndex={-1} data-act={view.act} style={{ '--node': `${plan.node}px`, '--hit': `${plan.hit}px` } as CSSProperties}>
      {size.w > 0 && <div className="map-plan" style={{ width: plan.cross, height: plan.long, ...(img && { backgroundImage: `url("${img.src}")` }) }}>
        <svg className="map-lines" width={plan.cross} height={plan.long} aria-hidden="true">
          {[...nodes].sort((a, b) => Number(visited.has(a.id)) - Number(visited.has(b.id))).flatMap((n) => n.next.map((id) => {
            const a = spots.get(n.id), b = spots.get(id);
            if (!a || !b) return null;
            const walked = visited.has(n.id) && visited.has(id), open = n.id === view.nodeId && next.has(id), lost = !walked && !still.has(n.id), d = roadPath(a, b);
            return <g key={`${n.id}>${id}`} className={walked ? 'walked' : open ? 'open' : lost ? 'lost' : ''}><path className="bed" d={d} /><path className="road" d={d} /></g>;
          }))}
          {view.nodeId === null && order.map((id) => { const b = spots.get(id); return b && <g key={id} className="open"><path className="bed" d={roadPath(start, b)} /><path className="road" d={roadPath(start, b)} /></g>; })}
        </svg>
        <ol className="map-nodes">
          {nodes.map((n) => {
            const p = spots.get(n.id)!, can = next.has(n.id) && !readOnly, nth = can ? order.indexOf(n.id) + 1 : undefined, isHere = n.id === view.nodeId, mine = me?.vote === n.id, done = visited.has(n.id);
            const who = votes.filter((v) => v.vote === n.id), name = n.kind === 'boss' && boss ? `${t('room.boss')}, ${l(boss.name)}` : t(`room.${n.kind}`);
            return (
              <li key={n.id} data-anchor={readOnly ? undefined : `n:${n.id}`} style={{ left: p.x, top: p.y }} className={`node node-${n.kind} ${done ? 'done' : ''} ${isHere ? 'here' : ''} ${next.has(n.id) ? 'open' : ''} ${mine ? 'mine' : ''} ${!done && !still.has(n.id) ? 'lost' : ''}`}>
                <button type="button" data-key={nth} disabled={!can || waiting} aria-current={isHere ? 'location' : undefined} aria-label={t('map.nodeAria', { kind: name, n: n.floor }) + (done ? `, ${t('map.visited')}` : '')} title={name} onClick={() => { sfx('drive'); act({ t: 'vote', node: n.id }); }}>
                  {n.kind === 'boss' && boss ? <><TankSprite look={boss.look} asset={`enemy/${boss.id}`} flip /><span className="boss-name">{l(boss.name)}</span></> : <span className="tok"><Icon name={NODE_ICON[n.kind]} size={Math.round(plan.node * 0.62)} /></span>}
                  {can && <Key n={nth} />}
                </button>
                {who.length > 0 && view.players.length > 1 && <span className="node-votes">{who.map((v) => <SeatMark key={v.id} i={view.players.indexOf(v)} />)}</span>}
              </li>
            );
          })}
        </ol>
        <span className="map-tank" ref={tank} style={{ left: here.x, top: here.y }} aria-hidden="true"><TankSprite look={look} asset={`tank/${me?.tank ?? 'casemate'}`} /></span>
      </div>}
    </div>
  );
}
export function MapLegend() {
  const { t } = useI18n();
  return <ul className="map-legend">{LEGEND.map((k) => <li key={k} className={`node-${k}`}><span className="tok"><Icon name={NODE_ICON[k]} size={20} /></span>{t(`room.${k}`)}</li>)}</ul>;
}
