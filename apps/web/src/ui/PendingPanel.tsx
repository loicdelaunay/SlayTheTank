import { useLayoutEffect, useRef, useState } from 'react';
import type { PendingChoice } from '@angle-mort/engine';
import { sfx } from '../audio/audio.ts';
import { isKey, useI18n } from '../i18n/index.ts';
import { act, useGame } from '../store/game.ts';
import { CardGrid, PaintPreview } from './CardGrid.tsx';
import { Btn } from './kit.tsx';

/**
 * Choix de cartes demandé par le moteur. Fenêtre modale : tant qu'elle est ouverte, le terrain derrière elle ne
 * prend ni le focus ni les raccourcis. On peut la replier pour relire le terrain.
 */
export function PendingPanel({ pending }: { pending: PendingChoice }) {
  const { t } = useI18n();
  const waiting = useGame((s) => s.waiting.length > 0);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [hidden, setHidden] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.showModal();
    el.querySelector<HTMLElement>('.card-btn')?.focus({ preventScroll: true });
    return () => el.close();
  }, [hidden]);
  const { min, max } = pending;
  const actionKey = `choice.${pending.action}`;
  const title = isKey(actionKey) ? t(actionKey, { n: max }) : t('choice.take', { n: max });
  const pick = (uid: string): void => {
    sfx('card');
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(uid)) n.delete(uid);
      else { if (n.size >= max) { const [first] = n; if (first !== undefined) n.delete(first); } n.add(uid); }
      return n;
    });
  };
  const send = (uids: string[]): void => { sfx(pending.action === 'upgrade' ? 'paint' : 'click'); act({ t: 'choose', id: pending.id, uids }); };
  if (hidden) return <Btn kind="red" className="pending-back" autoFocus onClick={() => setHidden(false)} icon="cards">{t('choice.back')}</Btn>;
  const painting = pending.action === 'upgrade', last = pending.options.find((c) => c.uid === [...picked].at(-1));
  return (
    <dialog className="pending" ref={box} aria-label={title} onCancel={(e) => { e.preventDefault(); setHidden(true); }} onClose={() => { if (box.current?.open === false) setHidden(true); }}>
      <div className={`pending-in sheet ${painting ? 'painting' : ''}`}>
        <header className="modal-head"><h2>{title}</h2><Btn small kind="plain" onClick={() => setHidden(true)}>{t('choice.hide')}</Btn></header>
        <div className="modal-body"><p className="note">{min === max ? t('choice.exact', { n: max }) : t('choice.upTo', { n: max })}</p><CardGrid cards={pending.options} onPick={pick} picked={picked} unsorted={pending.kind !== 'deck'} /></div>
        {painting && <aside className="painting-view" aria-live="polite">{last ? <PaintPreview card={last} /> : <p className="note">{t('choice.paintHint')}</p>}</aside>}
        <footer className="row-end">
          {min === 0 && <Btn disabled={waiting} onClick={() => send([])}>{t('choice.none')}</Btn>}
          <Btn kind="red" data-confirm="" busy={waiting} disabled={picked.size < Math.max(1, min)} onClick={() => send([...picked])}>{t('choice.ok', { n: picked.size, max })}</Btn>
        </footer>
      </div>
    </dialog>
  );
}
