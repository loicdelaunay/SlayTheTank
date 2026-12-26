import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { cardNumbers, type CardInst, type RunView } from '@angle-mort/engine';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn } from '../ui/kit.tsx';
import { Card } from '../ui/Card.tsx';

export interface HandApi {
  select: (uid: string | null) => void;
  /** Glisser : position écran du pointeur, null à l'abandon. */
  drag: (uid: string, at: { x: number; y: number } | null) => void;
  drop: (uid: string, at: { x: number; y: number }) => void;
  play: (uid: string) => void;
}
interface Props { view: RunView; hand: CardInst[]; selected: string | null; needsTarget: (c: CardInst) => boolean; playable: (c: CardInst) => boolean; locked: boolean; targetId: string | null; api: HandApi; compact: boolean }

/** Main en éventail. Souris : survol, clic ou glisser. Doigt : toucher agrandit, glisser joue. */
export const Hand = memo(function Hand({ view, hand, selected, needsTarget, playable, locked, targetId, api, compact }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLUListElement>(null), probe = useRef<HTMLLIElement>(null);
  const [avail, setAvail] = useState(800);
  const [cw, setCw] = useState(150);
  const [hover, setHover] = useState<string | null>(null);
  const press = useRef<{ uid: string; x: number; y: number; id: number; el: HTMLElement; dragging: boolean; touch: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // La largeur d'une carte vient du CSS (--hw) : on la mesure sur un témoin invisible.
    const read = (): void => { setAvail(el.clientWidth); setCw(probe.current?.offsetWidth || 150); };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { if (hover && !hand.some((c) => c.uid === hover)) setHover(null); }, [hand, hover]);

  // Seule la carte choisie dépend de la cible : les autres gardent les mêmes valeurs et ne sont pas redessinées.
  const numbers = useMemo(() => new Map(hand.map((c) => [c.uid, cardNumbers(view, view.you, c)])), [view, hand]);
  const aimed = useMemo(() => { const c = targetId ? hand.find((h) => h.uid === selected) : undefined; return c && targetId ? cardNumbers(view, view.you, c, targetId) : null; }, [view, hand, selected, targetId]);
  const n = hand.length, step = n > 1 ? Math.min(cw * 1.04, (avail - cw - 8) / (n - 1)) : 0, start = (avail - cw - step * (n - 1)) / 2;
  const focusIdx = hand.findIndex((c) => c.uid === (selected ?? hover));
  // Les voisines s'écartent de la carte agrandie quand la main est serrée.
  const spread = focusIdx >= 0 && step < cw * 0.9 ? Math.min(cw * 0.28, cw - step) : 0;

  // Agrandie, une carte de bord reste entière à l'écran (facteurs repris de combat.css).
  const grow = ((compact ? 1.95 : 1.42) - 1) / 2, keep = (left: number): number => Math.min(avail - cw * (1 + grow) + 5, Math.max(cw * grow - 5, left));
  return (
    <ul className={`hand ${selected ? 'has-selection' : ''}`} ref={box} aria-label={t('combat.hand')}>
      <li ref={probe} className="hand-probe" aria-hidden="true" />
      {hand.map((c, i) => {
        const nums = (c.uid === selected && aimed) || numbers.get(c.uid) || cardNumbers(view, view.you, c), ok = playable(c) && !locked;
        const off = i - (n - 1) / 2, isSel = c.uid === selected, isHot = isSel || (c.uid === hover && !selected);
        const shift = focusIdx >= 0 && i !== focusIdx ? (i < focusIdx ? -spread : spread) : 0;
        const at = start + i * step + shift, style = { left: isHot ? keep(at) : at, '--rot': `${isHot ? 0 : off * Math.min(compact ? 1.4 : 2.6, 14 / Math.max(n, 5))}deg`, '--dip': `${isHot ? 0 : off * off * Math.min(2.2, 16 / Math.max(n, 4))}px`, zIndex: isHot ? 60 : 10 + i } as CSSProperties;
        return (
          <li key={c.uid} className={`slot ${isSel ? 'sel' : ''} ${isHot ? 'hot' : ''} ${ok ? 'ok' : 'no'}`} style={style}>
            <button
              type="button" className="slot-btn" aria-pressed={isSel} aria-keyshortcuts={i < 10 ? String((i + 1) % 10) : undefined}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !press.current) { setHover(c.uid); sfx('hover'); } }}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover((h) => (h === c.uid ? null : h)); }}
              onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHover(c.uid); }}
              onBlur={() => setHover((h) => (h === c.uid ? null : h))}
              onPointerDown={(e) => { if (e.button !== 0) return; press.current = { uid: c.uid, x: e.clientX, y: e.clientY, id: e.pointerId, el: e.currentTarget, dragging: false, touch: e.pointerType !== 'mouse' }; }}
              onPointerMove={(e) => {
                const p = press.current;
                if (!p || p.id !== e.pointerId) return;
                if (!p.dragging) {
                  if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 9) return;
                  // Un geste horizontal du doigt fait défiler les cartes sous le pouce au lieu de jouer.
                  if (p.touch && Math.abs(e.clientX - p.x) > Math.abs(e.clientY - p.y) * 1.3 && e.clientY > p.y - 14) {
                    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-card]');
                    const uid = el?.dataset.card;
                    if (uid && uid !== selected) api.select(uid);
                    return;
                  }
                  if (!ok) { press.current = null; api.select(c.uid); sfx('error'); return; }
                  p.dragging = true;
                  p.el.setPointerCapture(e.pointerId);
                  api.select(c.uid);
                }
                if (!needsTarget(c)) p.el.style.translate = `${e.clientX - p.x}px ${e.clientY - p.y}px`;
                api.drag(c.uid, { x: e.clientX, y: e.clientY });
              }}
              onPointerUp={(e) => {
                const p = press.current;
                press.current = null;
                if (!p?.dragging) return;
                const el = p.el; // le navigateur émet un clic après le glisser : on l'ignore
                el.dataset.dragged = '1';
                setTimeout(() => { delete el.dataset.dragged; }, 0);
                el.style.translate = '';
                api.drag(c.uid, null);
                api.drop(c.uid, { x: e.clientX, y: e.clientY });
              }}
              onPointerCancel={() => { const p = press.current; press.current = null; if (p) p.el.style.translate = ''; api.drag(c.uid, null); }}
              onClick={(e) => {
                if (e.currentTarget.dataset.dragged) return;
                if (isSel && !needsTarget(c) && ok) api.play(c.uid); else api.select(isSel ? null : c.uid);
              }}
              data-card={c.uid}
            >
              <Card card={c} live={nums} cost={nums.cost.now} mini={compact && !isHot} />
              {i < 10 && !compact && <kbd aria-hidden="true">{(i + 1) % 10}</kbd>}
            </button>
            {isSel && !needsTarget(c) && ok && <Btn kind="red" small className="slot-play" onClick={() => api.play(c.uid)}>{t('combat.play')}</Btn>}
          </li>
        );
      })}
    </ul>
  );
});
