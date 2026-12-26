import { useMemo, useState } from 'react';
import { CARDS, type CardInst } from '@angle-mort/engine';
import { useI18n } from '../i18n/index.ts';
import { Card, CardGlossary } from './Card.tsx';
import { Btn, Modal } from './kit.tsx';

const TYPE_ORDER = { shot: 0, maneuver: 1, system: 2, malus: 3 } as const;
export const sortCards = <T extends Pick<CardInst, 'id' | 'up'>>(cards: readonly T[]): T[] =>
  [...cards].sort((a, b) => {
    const x = CARDS[a.id], y = CARDS[b.id];
    if (!x || !y) return a.id < b.id ? -1 : 1;
    const cost = (c: typeof x): number => (typeof c.cost === 'number' ? c.cost : 9);
    return TYPE_ORDER[x.type] - TYPE_ORDER[y.type] || cost(x) - cost(y) || (x.id < y.id ? -1 : x.id > y.id ? 1 : Number(b.up) - Number(a.up));
  });

/** Grille de cartes ; toucher une carte l'agrandit, ou la coche si `onPick` est fourni. */
export function CardGrid({ cards, onPick, picked, unsorted }: { cards: readonly CardInst[]; onPick?: (uid: string) => void; picked?: ReadonlySet<string>; unsorted?: boolean }) {
  const [zoom, setZoom] = useState<CardInst | null>(null);
  const list = useMemo(() => (unsorted ? cards : sortCards(cards)), [cards, unsorted]);
  return (
    <>
      <ul className="card-grid">
        {list.map((c) => (
          <li key={c.uid}>
            <button type="button" className={`card-btn ${picked?.has(c.uid) ? 'picked' : ''}`} aria-pressed={onPick ? !!picked?.has(c.uid) : undefined} onClick={() => (onPick ? onPick(c.uid) : setZoom(c))}><Card card={c} /></button>
          </li>
        ))}
      </ul>
      {zoom && <CardZoom card={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}

/** Carte en grand, avec l'aperçu une fois peinte et le glossaire. */
export function CardZoom({ card, onClose }: { card: Pick<CardInst, 'id' | 'up'>; onClose: () => void }) {
  const { l, t } = useI18n();
  const [up, setUp] = useState(card.up);
  const def = CARDS[card.id];
  if (!def) return null;
  return (
    <Modal title={l(def.name)} onClose={onClose} className="zoom">
      <div className="zoom-in">
        <div><Card card={{ id: card.id, up }} /></div>
        <div>
          <CardGlossary card={{ id: card.id, up }} />
          {def.up && <Btn small icon="brush" aria-pressed={up} onClick={() => setUp(!up)}>{t(up ? 'card.seeBare' : 'card.seePainted')}</Btn>}
        </div>
      </div>
    </Modal>
  );
}
