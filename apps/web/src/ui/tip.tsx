import { create } from 'zustand';
import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';

interface TipState { owner: string | null; rect: DOMRect | null; body: ReactNode; show: (owner: string, rect: DOMRect, body: ReactNode) => void; hide: (owner?: string) => void }
const useTips = create<TipState>((set, get) => ({
  owner: null, rect: null, body: null,
  show: (owner, rect, body) => set({ owner, rect, body }),
  hide: (owner) => { if (!owner || get().owner === owner) set({ owner: null, rect: null, body: null }); },
}));
export const hideTips = (): void => useTips.getState().hide();

/** Une fonction n'est appelée qu'à l'ouverture : utile quand le texte coûte cher à composer. */
type Body = ReactNode | (() => ReactNode);

/** Infobulle : survol à la souris, focus au clavier, toucher bref au doigt. */
export function Tip({ body, children, as: Tag = 'span', label, ...rest }: { body: Body; children: ReactNode; as?: 'span' | 'div' | 'li'; label?: string } & Omit<HTMLAttributes<HTMLElement>, 'children'>) {
  const id = useId();
  const open = (el: HTMLElement): void => useTips.getState().show(id, el.getBoundingClientRect(), typeof body === 'function' ? body() : body);
  const close = (): void => useTips.getState().hide(id);
  return (
    <Tag
      {...rest} tabIndex={0} aria-label={label} role={label && Tag !== 'li' ? 'note' : undefined}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') open(e.currentTarget); }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') close(); }}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) open(e.currentTarget); }}
      onBlur={close}
      onPointerUp={(e) => { if (e.pointerType !== 'mouse') { if (useTips.getState().owner === id) close(); else open(e.currentTarget); } }}
    >{children}</Tag>
  );
}

export function TipLayer() {
  const { rect, body, hide, owner } = useTips();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!rect || !el) { setPos(null); return; }
    const w = el.offsetWidth, h = el.offsetHeight, m = 8;
    const x = Math.min(innerWidth - w - m, Math.max(m, rect.left + rect.width / 2 - w / 2));
    const below = rect.bottom + m + h < innerHeight;
    setPos({ x, y: below ? rect.bottom + m : Math.max(m, rect.top - h - m) });
  }, [rect, body]);
  useLayoutEffect(() => {
    if (!owner) return;
    const off = (e: PointerEvent): void => { if (e.pointerType !== 'mouse') setTimeout(() => { if (useTips.getState().owner === owner) hide(owner); }, 0); };
    const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') hide(); };
    const t = setTimeout(() => addEventListener('pointerdown', off), 60);
    addEventListener('keydown', key);
    return () => { clearTimeout(t); removeEventListener('pointerdown', off); removeEventListener('keydown', key); };
  }, [owner, hide]);
  if (!rect) return null;
  return <div ref={ref} className="tip sheet" role="tooltip" style={{ left: pos?.x ?? -999, top: pos?.y ?? -999 }}>{body}</div>;
}
