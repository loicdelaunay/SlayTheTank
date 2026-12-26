import { useMemo, useState, type ReactNode } from 'react';
import { CARDS, type CardInst } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';
import { Card, CardBtn, CardGlossary } from './Card.tsx';
import { Key } from './optionKeys.tsx';
import { Btn, Modal } from './kit.tsx';

const TYPE_ORDER = { shot: 0, maneuver: 1, system: 2, malus: 3 } as const;
export const sortCards = <T extends Pick<CardInst, 'id' | 'up'>>(cards: readonly T[]): T[] =>
  [...cards].sort((a, b) => {
    const x = CARDS[a.id], y = CARDS[b.id];
    if (!x || !y) return a.id < b.id ? -1 : 1;
    const cost = (c: typeof x): number => (typeof c.cost === 'number' ? c.cost : 9);
    return TYPE_ORDER[x.type] - TYPE_ORDER[y.type] || cost(x) - cost(y) || (x.id < y.id ? -1 : x.id > y.id ? 1 : Number(b.up) - Number(a.up));
  });

/** Grille de cartes ; toucher une carte l'agrandit, ou la coche si `onPick` est fourni (l'œil sert alors à l'agrandir). */
export function CardGrid({ cards, onPick, picked, unsorted }: { cards: readonly CardInst[]; onPick?: (uid: string) => void; picked?: ReadonlySet<string>; unsorted?: boolean }) {
  const { t, l } = useI18n();
  const [zoom, setZoom] = useState<CardInst | null>(null);
  const list = useMemo(() => (unsorted ? cards : sortCards(cards)), [cards, unsorted]);
  return (
    <>
      <ul className="card-grid">
        {list.map((c, i) => (
          <li key={c.uid}>
            <CardBtn card={c} data-key={onPick && i < 10 ? i + 1 : undefined} className={`card-btn ${picked?.has(c.uid) ? 'picked' : ''}`} aria-pressed={onPick ? !!picked?.has(c.uid) : undefined} onClick={() => (onPick ? onPick(c.uid) : setZoom(c))}><Card card={c} />{onPick && <Key n={i + 1} />}</CardBtn>
            {onPick && CARDS[c.id] && <button type="button" className="card-look" aria-label={t('card.look', { name: l(CARDS[c.id]?.name) })} title={t('card.look', { name: l(CARDS[c.id]?.name) })} onClick={() => setZoom(c)}><Icon name="eye" size={24} /></button>}
          </li>
        ))}
      </ul>
      {zoom && <CardZoom card={zoom} onClose={() => setZoom(null)} />}
    </>
  );
}

/** Carte en grand, avec l'aperçu une fois peinte et le glossaire. `action` : bouton principal, par exemple « Prendre ». */
export function CardZoom({ card, onClose, action }: { card: Pick<CardInst, 'id' | 'up'>; onClose: () => void; action?: ReactNode }) {
  const { l, t } = useI18n();
  const [up, setUp] = useState(card.up);
  const def = CARDS[card.id];
  if (!def) return null;
  return (
    <Modal title={l(def.name)} onClose={onClose} className="zoom">
      <div className="zoom-in">
        <div><Card card={{ id: card.id, up }} {...(up && !card.up && { versus: { id: card.id, up: false } })} /></div>
        <div>
          <CardGlossary card={{ id: card.id, up }} />
          <div className="zoom-do">{action}{def.up && !card.up && <Btn small icon="brush" aria-pressed={up} onClick={() => setUp(!up)}>{t(up ? 'card.seeBare' : 'card.seePainted')}</Btn>}</div>
        </div>
      </div>
    </Modal>
  );
}
/** Une carte avant et après peinture, côte à côte. Ce qui change est coloré. */
export function PaintPreview({ card }: { card: Pick<CardInst, 'id' | 'up'> }) {
  const { t, l } = useI18n(), before = { id: card.id, up: false };
  return (
    <div className="paint-preview" role="group" aria-label={t('card.paintAria', { name: l(CARDS[card.id]?.name) })}>
      <figure><Card card={before} /><figcaption>{t('card.before')}</figcaption></figure><Icon name="next" size={26} />
      <figure><Card card={{ id: card.id, up: true }} versus={before} /><figcaption>{t('card.after')}</figcaption></figure>
    </div>
  );
}
