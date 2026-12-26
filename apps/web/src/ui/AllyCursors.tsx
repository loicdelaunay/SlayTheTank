import { useEffect, useRef } from 'react';
import type { CursorAt } from '@angle-mort/server/protocol';
import { SEAT_COLORS, type Seat } from '../combat/UnitView.tsx';
import { allyCursors, anchorAt, onCursor, within, type Box } from '../store/cursors.ts';
import { send, useGame } from '../store/game.ts';
import { motionReduced } from '../store/settings.ts';

const EVERY_MS = 50, IDLE_MS = 6000, LINGER_MS = 900;
const root = (): Element | null => document.querySelector('.combat, .room');
const boxOf = (el: HTMLElement): Box => { const r = el.getBoundingClientRect(); return { id: el.dataset.anchor!, left: r.left, top: r.top, width: r.width, height: r.height }; };

/** Où pointe ce joueur, dans un repère que ses alliés affichent aussi. */
function look(x: number, y: number, held: boolean, you: string): CursorAt | null {
  const under = document.elementFromPoint(x, y);
  if (!under || under.closest('dialog, .runbar')) return null;
  const all = [...(root()?.querySelectorAll<HTMLElement>('[data-anchor]') ?? [])], stage = all.find((e) => e.dataset.anchor === 'stage');
  const card = held ? undefined : under.closest<HTMLElement>('[data-card]')?.dataset.card;
  if (stage && (card || y > stage.getBoundingClientRect().bottom)) {
    // Dans sa main : chez les autres, c'est sur sa fiche que ça se passe.
    const bar = document.querySelector('.deckbar')?.getBoundingClientRect();
    if (!bar) return null;
    const at = within({ id: `p:${you}`, left: bar.left, top: bar.top, width: bar.width, height: bar.height }, x, Math.max(bar.top, y));
    return { ...at, ...(card && { card }) };
  }
  return anchorAt(x, y, all.map(boxOf));
}

/** Suit la souris (ou le doigt, tant qu'il appuie) et la montre aux alliés. */
function useShare(you: string): void {
  useEffect(() => {
    let last = '', timer: ReturnType<typeof setTimeout> | undefined, linger: ReturnType<typeof setTimeout> | undefined, next: (() => CursorAt | null) | null = null;
    const emit = (at: CursorAt | null): void => { const key = JSON.stringify(at); if (key !== last && send({ m: 'cursor', at })) last = key; };
    const flush = (): void => {
      timer = undefined;
      if (!next) return;
      emit(next()); next = null;
      timer = setTimeout(flush, EVERY_MS);
    };
    const gone = (): void => { next = null; clearTimeout(linger); emit(null); };
    const move = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse' && e.buttons === 0) return;
      clearTimeout(linger);
      const { clientX: x, clientY: y } = e, held = e.buttons > 0;
      next = () => look(x, y, held, you);
      if (!timer) flush();
    };
    const up = (e: PointerEvent): void => { if (e.pointerType !== 'mouse') { clearTimeout(linger); linger = setTimeout(gone, LINGER_MS); } };
    const hide = (): void => { if (document.hidden) gone(); };
    const page = document.documentElement;
    addEventListener('pointermove', move, { passive: true }); addEventListener('pointerdown', move, { passive: true });
    addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('blur', gone);
    page.addEventListener('pointerleave', gone); document.addEventListener('visibilitychange', hide);
    return () => {
      removeEventListener('pointermove', move); removeEventListener('pointerdown', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('blur', gone);
      page.removeEventListener('pointerleave', gone); document.removeEventListener('visibilitychange', hide);
      clearTimeout(timer); clearTimeout(linger); emit(null);
    };
  }, [you]);
}

/** Curseur de chaque allié, à sa couleur, avec la carte qu'il regarde. Placé à la main, image par image. */
export function AllyCursors({ seats, you, cardName }: { seats: readonly Seat[]; you: string; cardName: (player: string, uid: string) => string }) {
  useShare(you);
  const box = useRef<HTMLDivElement>(null), names = useRef(cardName);
  names.current = cardName;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const shown = new Map<string, { x: number; y: number }>();
    let raf = 0, nap: ReturnType<typeof setTimeout> | undefined, before = 0;
    const draw = (now: number): void => {
      const step = motionReduced() ? 1 : 1 - Math.exp(-Math.min(100, now - before) / 45), anchors = new Map<string, HTMLElement>();
      before = now;
      for (const a of root()?.querySelectorAll<HTMLElement>('[data-anchor]') ?? []) if (!anchors.has(a.dataset.anchor!)) anchors.set(a.dataset.anchor!, a);
      let moving = false, any = false;
      for (const item of el.querySelectorAll<HTMLElement>('[data-who]')) {
        const who = item.dataset.who!, c = allyCursors().get(who), a = c && anchors.get(c.at.on), line = el.querySelector<SVGPathElement>(`[data-line="${CSS.escape(who)}"]`);
        if (!c || !a) { shown.delete(who); item.hidden = true; line?.setAttribute('d', ''); continue; }
        any = true;
        const r = boxOf(a), tx = Math.max(4, Math.min(innerWidth - 14, r.left + (r.width * c.at.x) / 1000)), ty = Math.max(4, Math.min(innerHeight - 18, r.top + (r.height * c.at.y) / 1000));
        const p = shown.get(who) ?? { x: tx, y: ty };
        p.x += (tx - p.x) * step; p.y += (ty - p.y) * step;
        if (Math.hypot(tx - p.x, ty - p.y) > 0.4) moving = true; else { p.x = tx; p.y = ty; }
        shown.set(who, p);
        item.hidden = false;
        item.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        const home = c.at.on === `p:${who}`, card = c.at.card ? names.current(who, c.at.card) : '';
        item.classList.toggle('idle', now - c.moved > IDLE_MS);
        item.classList.toggle('home', home); // sur sa propre fiche, son nom est déjà écrit
        item.classList.toggle('flip', p.x > innerWidth - 190);
        const label = item.querySelector<HTMLElement>('.cursor-card')!;
        if (label.textContent !== card) label.textContent = card;
        // Il vise : un fil relie sa fiche à son curseur.
        const aim = useGame.getState().hovers[who]?.target && !home ? anchors.get(`p:${who}`) : undefined;
        if (aim) { const b = boxOf(aim), x0 = b.left + b.width, y0 = b.top + b.height * 0.4; line?.setAttribute('d', `M${x0} ${y0}Q${(x0 + p.x) / 2} ${Math.min(y0, p.y) - 40} ${p.x} ${p.y}`); } else line?.setAttribute('d', '');
      }
      clearTimeout(nap);
      raf = 0;
      // Au repos, un coup d'œil de temps en temps suffit : la page peut avoir défilé sous un curseur immobile.
      if (moving) raf = requestAnimationFrame(draw); else if (any) nap = setTimeout(kick, 250);
    };
    const kick = (): void => { clearTimeout(nap); if (!raf) { before = performance.now() - 16; raf = requestAnimationFrame(draw); } };
    onCursor(kick); kick();
    return () => { onCursor(null); cancelAnimationFrame(raf); clearTimeout(nap); };
  }, []);
  const allies = seats.filter((s) => s.id !== you);
  return (
    <div className="ally-cursors" ref={box} aria-hidden="true">
      <svg>{allies.map((s) => <path key={s.id} data-line={s.id} stroke={SEAT_COLORS[s.index % 4]} />)}</svg>
      {allies.map((s) => (
        <div key={s.id} data-who={s.id} hidden style={{ '--seat': SEAT_COLORS[s.index % 4] } as React.CSSProperties}>
          <svg className="cursor-tip" viewBox="0 0 22 26"><path d="M2 2V20L7.200 15.600L10.600 23.600L14.400 22L11 14.200H18Z" /></svg>
          <span className="cursor-tag"><b>{s.name}</b><i className="cursor-card" /></span>
        </div>
      ))}
    </div>
  );
}
