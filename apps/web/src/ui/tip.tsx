import { create } from 'zustand';
import { createContext, Fragment, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';

interface TipState { /** À côté de l'élément plutôt que dessous : l'explication d'une carte ne cache pas la carte. */ side: boolean; owner: string | null; el: HTMLElement | null; rect: DOMRect | null; body: ReactNode; show: (owner: string, el: HTMLElement, body: ReactNode, side?: boolean) => void; hide: (owner?: string) => void }
const useTips = create<TipState>((set, get) => ({
  side: false, owner: null, el: null, rect: null, body: null,
  show: (owner, el, body, side = false) => set({ owner, el, rect: el.getBoundingClientRect(), body, side }),
  hide: (owner) => { if (!owner || get().owner === owner) set({ owner: null, el: null, rect: null, body: null }); },
}));
export const hideTips = (): void => useTips.getState().hide();

/** Une fonction n'est appelée qu'à l'ouverture : utile quand le texte coûte cher à composer. */
type Body = ReactNode | (() => ReactNode);
const render = (b: Body): ReactNode => (typeof b === 'function' ? b() : b);

const Group = createContext<Map<string, Body> | null>(null);
/**
 * Regroupe de petites infobulles voisines : au doigt, toucher n'importe où dans le groupe les montre toutes d'un
 * coup, au lieu d'exiger de viser une pastille de 20 px. `onTap` prend la main sur l'infobulle (viser l'ennemi).
 */
export function TipGroup({ children, onTap, ...rest }: { children: ReactNode; onTap?: (() => void) | undefined } & Omit<HTMLAttributes<HTMLDivElement>, 'children'>) {
  const id = useId(), [bodies] = useState(() => new Map<string, Body>());
  const tap = (el: HTMLElement): void => {
    if (onTap) { onTap(); return; }
    if (useTips.getState().owner === id) { useTips.getState().hide(id); return; }
    if (bodies.size) useTips.getState().show(id, el, [...bodies].map(([k, b]) => <Fragment key={k}>{render(b)}</Fragment>));
  };
  return <Group.Provider value={bodies}><div {...rest} data-tips="" onPointerUp={(e) => { if (e.pointerType !== 'mouse' && !(e.target as Element).closest('button')) tap(e.currentTarget); }}>{children}</div></Group.Provider>;
}

/** Infobulle : survol à la souris, focus au clavier, toucher bref au doigt. */
export function Tip({ body, children, as: Tag = 'span', label, ...rest }: { body: Body; children: ReactNode; as?: 'span' | 'div' | 'li'; label?: string } & Omit<HTMLAttributes<HTMLElement>, 'children'>) {
  const id = useId(), group = useContext(Group);
  useEffect(() => { group?.set(id, body); });
  useEffect(() => () => { group?.delete(id); }, [group, id]);
  const open = (el: HTMLElement): void => useTips.getState().show(id, el, render(body));
  const close = (): void => useTips.getState().hide(id);
  return (
    <Tag
      {...rest} tabIndex={0} aria-label={label} role={label && Tag !== 'li' ? 'note' : undefined}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') open(e.currentTarget); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') close(); }}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) open(e.currentTarget); }}
      onBlur={close}
      onPointerUp={(e) => { if (e.pointerType !== 'mouse' && !group) { if (useTips.getState().owner === id) close(); else open(e.currentTarget); } }}
    >{children}</Tag>
  );
}

/** Infobulle posée à côté d'un bouton, au survol de la souris ou au focus clavier. */
export function useSideTip(body: () => ReactNode): Pick<HTMLAttributes<HTMLElement>, 'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'> {
  const id = useId();
  useEffect(() => () => useTips.getState().hide(id), [id]);
  const open = (el: HTMLElement): void => useTips.getState().show(id, el, body(), true), close = (): void => useTips.getState().hide(id);
  return {
    onPointerEnter: (e) => { if (e.pointerType === 'mouse') open(e.currentTarget); },
    onPointerLeave: (e) => { if (e.pointerType === 'mouse') close(); },
    onFocus: (e) => { if (e.currentTarget.matches(':focus-visible')) open(e.currentTarget); },
    onBlur: close,
  };
}

export function TipLayer() {
  const { rect, body, hide, owner, side } = useTips();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!rect || !el) { setPos(null); return; }
    // Dans la couche supérieure du navigateur : visible aussi par-dessus une fenêtre ouverte.
    if (el.showPopover && !el.matches(':popover-open')) el.showPopover();
    const w = el.offsetWidth, h = el.offsetHeight, m = 8;
    if (side) {
      const right = rect.right + m + w < innerWidth, left = rect.left - m - w > 0;
      if (right || left) { setPos({ x: right ? rect.right + m : rect.left - m - w, y: Math.max(m, Math.min(innerHeight - h - m, rect.top)) }); return; }
    }
    const x = Math.min(innerWidth - w - m, Math.max(m, rect.left + rect.width / 2 - w / 2));
    const below = rect.bottom + m + h < innerHeight;
    setPos({ x, y: below ? rect.bottom + m : Math.max(m, rect.top - h - m) });
  }, [rect, body, side]);
  useLayoutEffect(() => {
    if (!owner) return;
    const off = (e: PointerEvent): void => { if (e.pointerType !== 'mouse' && !useTips.getState().el?.contains(e.target as Node)) setTimeout(() => { if (useTips.getState().owner === owner) hide(owner); }, 0); };
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') hide(); };
    const t = setTimeout(() => addEventListener('pointerdown', off), 60);
    addEventListener('keydown', key);
    return () => { clearTimeout(t); removeEventListener('pointerdown', off); removeEventListener('keydown', key); };
  }, [owner, hide]);
  if (!rect) return null;
  return <div ref={ref} popover="manual" className={`tip sheet ${side ? 'tip-card' : ''}`} role="tooltip" style={{ left: pos?.x ?? -999, top: pos?.y ?? -999 }}>{body}</div>;
}
