import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointer } from 'react';
import { cardNumbers, type CardInst, type RunView } from '@angle-mort/engine';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn } from '../ui/kit.tsx';
import { Card, CardGlossary } from '../ui/Card.tsx';
import { Carry, dealCards, holdSnap, type Fate } from './cardFx.ts';
import { HandWatch } from './HandWatch.tsx';
import { needsTwoRows, placeBig, placePop, planHand } from './handLayout.ts';

export interface HandApi {
  select: (uid: string | null) => void;
  /** Glisser : position écran du pointeur, null à l'abandon. */
  drag: (uid: string, at: { x: number; y: number } | null) => void;
  drop: (uid: string, at: { x: number; y: number }) => void;
  play: (uid: string) => void;
  /** Carte injouable qu'on a voulu emporter : on dit pourquoi. */
  deny: (uid: string) => void;
}
interface Props {
  view: RunView; hand: CardInst[]; selected: string | null; needsTarget: (c: CardInst) => boolean; playable: (c: CardInst) => boolean; locked: boolean; targetId: string | null; api: HandApi;
  compact: boolean; portrait: boolean;
  /** La cible est désignée : la carte reprend sa taille pour laisser voir le terrain. */
  aiming: boolean;
  /** Téléphone couché : bande de l'écran, sans ennemi, où agrandir une carte. */
  freeX: readonly [number, number] | null;
  /** Une carte est emportée : plus d'explications, place au terrain. */
  dragging: boolean;
  /** Où part une carte qui quitte la main. */
  fateOf: (uid: string) => Fate;
}
/** Appui en cours. `scrub` : le doigt parcourt la main ; `drag` : il emporte la carte. */
interface Press { uid: string; x: number; y: number; id: number; el: HTMLElement; touch: boolean; mode: 'press' | 'scrub' | 'drag'; moved?: Carry }

/** Main en éventail. Souris : survol, clic ou glisser. Doigt : toucher agrandit, glisser joue. */
export const Hand = memo(function Hand({ view, hand, selected, needsTarget, playable, locked, targetId, api, compact, portrait, aiming, freeX, dragging, fateOf }: Props) {
  const { t } = useI18n();
  const box = useRef<HTMLUListElement>(null), probe = useRef<HTMLLIElement>(null), bigProbe = useRef<HTMLLIElement>(null);
  const [size, setSize] = useState({ x: 0, w: 800, h: 200, card: 150, big: 210 });
  const [hover, setHover] = useState<string | null>(null);
  const [ready, setReady] = useState(false); // la main est mesurée : ses cartes sont à leur vraie place
  const press = useRef<Press | null>(null);
  const n = hand.length;

  // Deux rangs dès qu'une carte n'offre plus assez de prise au doigt ; on y reste jusqu'à une main vraiment courte,
  // pour que le terrain ne bouge pas à chaque carte jouée.
  const oneCard = useRef(0), two = useRef(false), turn = view.combat?.turn ?? 0, lastTurn = useRef(turn);
  if (lastTurn.current !== turn) { lastTurn.current = turn; two.current = false; }
  if (!portrait || n <= 4) two.current = false;
  else if (oneCard.current > 0 && needsTwoRows(n, size.w, oneCard.current)) two.current = true;
  const rows = two.current ? 2 : 1;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Les largeurs viennent du CSS (--hw, --hotw) : on les mesure sur des témoins invisibles.
    const read = (): void => {
      const next = { x: el.getBoundingClientRect().left, w: el.clientWidth, h: el.clientHeight, card: probe.current?.offsetWidth || 150, big: bigProbe.current?.offsetWidth || 210 };
      if (!el.classList.contains('two')) oneCard.current = next.card;
      setSize((s) => (Object.keys(next).every((k) => s[k as keyof typeof s] === next[k as keyof typeof next]) ? s : next));
    };
    read();
    setReady(true);
    const ro = new ResizeObserver(read);
    ro.observe(el);
    if (bigProbe.current) ro.observe(bigProbe.current);
    return () => ro.disconnect();
  }, [rows]);

  // Une carte qui entre en main vient de la pioche.
  const uids = useMemo(() => hand.map((c) => c.uid), [hand]), known = useRef<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    if (!ready) return;
    const fresh = uids.filter((u) => !known.current.has(u));
    known.current = new Set(uids);
    if (fresh.length) dealCards(fresh);
  }, [uids, ready]);

  // Seule la carte choisie dépend de la cible : les autres gardent les mêmes valeurs et ne sont pas redessinées.
  const numbers = useMemo(() => new Map(hand.map((c) => [c.uid, cardNumbers(view, view.you, c)])), [view, hand]);
  const aimed = useMemo(() => { const c = targetId ? hand.find((h) => h.uid === selected) : undefined; return c && targetId ? cardNumbers(view, view.you, c, targetId) : null; }, [view, hand, selected, targetId]);
  const plan = planHand(n, size, rows), free = freeX ? [freeX[0] - size.x, freeX[1] - size.x] as const : null;
  const focusIdx = aiming ? -1 : hand.findIndex((c) => c.uid === (selected ?? hover));
  // Les voisines s'écartent de la carte agrandie quand la main est serrée.
  const spread = focusIdx >= 0 && rows === 1 && !free && plan.step < size.card * 0.9 ? Math.min(size.card * 0.28, size.card - plan.step) : 0;

  /** Fin d'un appui, réussi ou non : plus rien ne suit le pointeur. */
  const release = (): Press | null => {
    const p = press.current;
    press.current = null;
    if (p?.mode === 'drag') holdSnap(p.uid);
    p?.moved?.drop();
    return p;
  };
  const cancel = (): void => { const p = release(); if (p?.mode === 'drag') api.drag(p.uid, null); };
  const live = useRef({ cancel });
  live.current = { cancel };
  // Clic droit ou Échap : la carte tenue revient en main. Le clic que le navigateur émet au relâcher est ignoré.
  const dropped = useRef(false);
  useEffect(() => {
    const back = (e: Event): void => {
      if (!press.current || (e instanceof KeyboardEvent && e.key !== 'Escape')) return;
      e.preventDefault();
      dropped.current = true;
      live.current.cancel();
      api.select(null);
    };
    addEventListener('contextmenu', back); addEventListener('keydown', back);
    return () => { removeEventListener('contextmenu', back); removeEventListener('keydown', back); };
  }, [api]);
  // La carte tenue peut quitter la main (fin de tour, défausse) : le geste s'arrête avec elle.
  useEffect(() => {
    if (hover && !hand.some((c) => c.uid === hover)) setHover(null);
    if (press.current && !hand.some((c) => c.uid === press.current?.uid)) live.current.cancel();
  }, [hand, hover]);

  const move = (e: ReactPointer): void => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (e.buttons === 0) { cancel(); return; } // relâché hors de portée : on ne traîne pas de carte fantôme
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (p.mode !== 'drag') {
      if (Math.hypot(dx, dy) < 9) return;
      // Un geste horizontal du doigt fait défiler les cartes sous le pouce au lieu de jouer.
      if (p.touch && (p.mode === 'scrub' ? dy > -36 : Math.abs(dx) > Math.abs(dy) * 1.3 && dy > -14)) {
        p.mode = 'scrub';
        const r = box.current?.getBoundingClientRect(), under = r && hand[plan.at(e.clientX - r.left, e.clientY - r.top)];
        if (under && under.uid !== p.uid) { p.uid = under.uid; sfx('hover'); }
        if (p.uid !== selected) api.select(p.uid);
        return;
      }
      const held = hand.find((c) => c.uid === p.uid);
      if (!held || !playable(held) || locked) { release(); api.select(p.uid); api.deny(p.uid); return; }
      p.mode = 'drag';
      p.el.setPointerCapture(e.pointerId);
      if (!needsTarget(held)) p.moved = new Carry(box.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(p.uid)}"]`) ?? p.el);
      api.select(p.uid);
    }
    p.moved?.move(dx, dy);
    api.drag(p.uid, { x: e.clientX, y: e.clientY });
  };

  // Explications à côté de la carte agrandie, du côté où il y a la place ; au-dessus d'elle sur un écran étroit.
  const read = focusIdx >= 0 && !dragging ? hand[focusIdx] : undefined;
  const pop = read ? placePop(placeBig(plan.left(focusIdx), size, free) - (size.big - size.card) / 2, size, innerWidth, portrait, !!free) : null;

  return (
    <HandWatch uids={uids} fateOf={fateOf}><ul className={`hand ${selected ? 'has-selection' : ''} ${rows === 2 ? 'two' : ''}`} ref={box} aria-label={t('combat.hand')}>
      <li ref={probe} className="hand-probe" aria-hidden="true" /><li ref={bigProbe} className="hand-probe hand-probe-big" aria-hidden="true" />
      {hand.map((c, i) => {
        const nums = (c.uid === selected && aimed) || numbers.get(c.uid) || cardNumbers(view, view.you, c), ok = playable(c) && !locked;
        const off = rows === 2 ? 0 : i - (n - 1) / 2, isSel = c.uid === selected, isHot = isSel ? !aiming : c.uid === hover && !selected;
        const shift = focusIdx >= 0 && i !== focusIdx ? (i < focusIdx ? -spread : spread) : 0, at = plan.left(i) + shift;
        const style = { left: isHot ? placeBig(at, size, free) : at, '--up': `${plan.up(i)}px`, '--rot': `${isHot ? 0 : off * Math.min(compact ? 1.4 : 2.6, 14 / Math.max(n, 5))}deg`, '--dip': `${isHot ? 0 : off * off * Math.min(2.2, 16 / Math.max(n, 4))}px`, zIndex: isHot ? 60 : 10 + i } as CSSProperties;
        const direct = isSel && !needsTarget(c) && ok;
        return (
          <li key={c.uid} className={`slot ${isSel ? 'sel' : ''} ${isHot ? 'hot' : ''} ${ok ? 'ok' : 'no'}`} style={style}>
            <button
              type="button" className="slot-btn" aria-pressed={isSel} aria-keyshortcuts={i < 10 ? String((i + 1) % 10) : undefined}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse' && !press.current) { setHover(c.uid); sfx('hover'); } }}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover((h) => (h === c.uid ? null : h)); }}
              onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHover(c.uid); }}
              onBlur={() => setHover((h) => (h === c.uid ? null : h))}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                dropped.current = false;
                // Capturé dès l'appui : un geste rapide sort de la carte avant son premier mouvement.
                e.currentTarget.setPointerCapture(e.pointerId);
                press.current = { uid: c.uid, x: e.clientX, y: e.clientY, id: e.pointerId, el: e.currentTarget, touch: e.pointerType !== 'mouse', mode: 'press' };
              }}
              onPointerMove={move}
              onPointerUp={(e) => {
                const p = release();
                if (!p || p.mode === 'press') return;
                const el = e.currentTarget; // le navigateur émet un clic après le geste : on l'ignore
                el.dataset.dragged = '1';
                setTimeout(() => { delete el.dataset.dragged; }, 0);
                if (p.mode === 'scrub') return;
                api.drag(p.uid, null);
                api.drop(p.uid, { x: e.clientX, y: e.clientY });
              }}
              onPointerCancel={cancel} onLostPointerCapture={cancel}
              onClick={(e) => {
                if (e.currentTarget.dataset.dragged || dropped.current) { dropped.current = false; return; }
                if (direct) api.play(c.uid); else api.select(isSel && isHot ? null : c.uid);
              }}
              data-card={c.uid}
            >
              <Card card={c} live={nums} cost={nums.cost.now} mini={compact && !isHot} />
              {i < 10 && !compact && <kbd aria-hidden="true">{(i + 1) % 10}</kbd>}
            </button>
            {direct && <Btn kind="red" small className="slot-play" onClick={() => api.play(c.uid)}>{t('combat.play')}</Btn>}
          </li>
        );
      })}
      {read && pop && <li key="pop" className={`hand-pop sheet ${pop.above ? 'above' : ''}`} style={{ left: pop.x, width: pop.w }} aria-hidden="true"><CardGlossary card={read} flavor={false} /></li>}
    </ul></HandWatch>
  );
});
