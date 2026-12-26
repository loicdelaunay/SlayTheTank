/** Pièces à débloquer : grises sur leur grappe tant qu'elles sont verrouillées, peintes ensuite. */
import { memo, useMemo } from 'react';
import { CARDS, CARD_TYPE_NAMES, RELICS, TANKS, unlockedBy, type TankXp } from '@angle-mort/engine';
import { pieceArt, relicArt } from '../art/cardArt.ts';
import { Icon } from '../art/icons.tsx';
import { assetImage } from '../art/manifest.ts';
import { sfx } from '../audio/audio.ts';
import { useI18n, type I18n } from '../i18n/index.ts';
import { isNamed, lockOf, xpOf, type Lock, type Piece } from '../progress.ts';
import { SprueFrame } from './Card.tsx';
import { CardZoom } from './CardGrid.tsx';
import { RelicZoom } from './Item.tsx';
import { Modal } from './kit.tsx';
import { XpToGo } from './level.tsx';

const defOf = ({ kind, id }: Piece) => (kind === 'card' ? CARDS[id] : RELICS[id]);
export const pieceName = (p: Piece, { l }: I18n): string => l(defOf(p)?.name) || p.id;
/** « Tir », « Artefact »… */
const pieceKind = (p: Piece, { t, l }: I18n): string => { const c = p.kind === 'card' ? CARDS[p.id] : undefined; return c ? l(CARD_TYPE_NAMES[c.type]) : t('bench.relic'); };

export const PiecePic = memo(function PiecePic({ piece, painted }: { piece: Piece; painted: boolean }) {
  const { kind, id } = piece, img = assetImage(`${kind}/${id}`), shown = img && (painted || kind === 'relic') ? img : undefined;
  const art = useMemo(() => {
    if (shown) return '';
    const card = kind === 'card' ? CARDS[id] : undefined, relic = kind === 'relic' ? RELICS[id] : undefined;
    return card ? pieceArt(card, painted) : relic ? `<g transform="translate(14 -2) scale(.92)">${relicArt(relic, painted)}</g>` : '';
  }, [shown, kind, id, painted]);
  // L'illustration finale d'une carte est une scène entière : la version verrouillée garde la pièce grise dessinée.
  return shown ? <img className={`piece-pic piece-${kind} ${painted ? '' : 'primer photo'}`} src={shown.src} alt="" draggable={false} loading="lazy" />
    : <svg className={`piece-pic ${painted ? '' : 'primer'}`} viewBox="0 0 120 92" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />;
});

/** Bouton d'une pièce : son dessin, son nom (ou « ? ») et sa rareté. */
export function PieceTile({ piece, lock, named = true, onOpen }: { piece: Piece; lock?: Lock | undefined; named?: boolean; onOpen: (p: Piece) => void }) {
  const i18n = useI18n(), { t, l } = i18n, def = defOf(piece);
  if (!def) return null;
  const name = pieceName(piece, i18n), what = `${pieceKind(piece, i18n)}, ${t(`rarity.${def.rarity}`)}`;
  const label = lock ? t('bench.lockedAria', { name: named ? name : t('bench.mystery'), what, n: lock.level, tank: l(TANKS[lock.tank].name) }) : `${name}. ${what}`;
  return (
    <button type="button" className={`piece rarity-${def.rarity} ${lock ? 'locked' : 'painted'}`} aria-label={label} title={lock && !named ? undefined : name} onClick={() => { sfx('click'); onOpen(piece); }}>
      <span className="piece-art"><PiecePic piece={piece} painted={!lock} /></span>
      <span className={`piece-name ${named ? '' : 'mystery'}`}><i className="gem" />{named ? name : '?'}</span>
    </button>
  );
}

/** Une carte verrouillée, au format carte. */
export function LockedCard({ id, lock, named, className }: { id: string; lock: Lock; named: boolean; className?: string }) {
  const { t, l } = useI18n(), def = CARDS[id], name = named ? l(def?.name) : '?';
  if (!def) return null;
  return (
    <div className={`card card-maneuver card-locked rarity-${def.rarity} fit-1 ${className ?? ''}`}>
      <SprueFrame painted={false} y={112} />
      <div className="card-art"><PiecePic piece={{ kind: 'card', id }} painted={false} /></div>
      <div className="card-title"><span className={!named ? 'mystery' : name.length > 21 ? 'xlong' : name.length > 14 ? 'long' : ''}>{name}</span></div>
      <div className="card-text"><p><Icon name="lock" size="1.25em" /><span>{t('bench.where', { n: lock.level, tank: l(TANKS[lock.tank].name) })}</span></p></div>
      <span className="card-rarity" aria-hidden="true" />
    </div>
  );
}

/** Détail d'une pièce : la carte ou l'artefact au complet, ou ce qu'il manque pour l'ouvrir. */
export function PieceZoom({ piece, xp, onClose }: { piece: Piece; xp: TankXp | undefined; onClose: () => void }) {
  const i18n = useI18n(), { t, l } = i18n, def = defOf(piece), lock = lockOf(piece.id, xp);
  if (!def) return null;
  if (!lock) return piece.kind === 'card' ? <CardZoom card={{ id: piece.id, up: false }} onClose={onClose} /> : <RelicZoom id={piece.id} onClose={onClose} />;
  const have = xpOf(xp, lock.tank), named = isNamed(lock, have), tank = l(TANKS[lock.tank].name);
  return (
    <Modal title={named ? pieceName(piece, i18n) : t('bench.mystery')} onClose={onClose}>
      <div className="lock-panel">
        <div className="lock-art"><PiecePic piece={piece} painted={false} /></div>
        <div className="lock-info">
          <PieceKind piece={piece} />
          <p className="lock-where"><Icon name="lock" size={24} /><b>{t('bench.where', { n: lock.level, tank })}</b></p>
          <p><XpToGo xp={have} level={lock.level} tank={lock.tank} /></p>
          {forAll(piece) && <p className="note">{t('bench.forAll')}</p>}
        </div>
      </div>
    </Modal>
  );
}
/** Nature et rareté, avec le même losange que sur les cartes. */
export function PieceKind({ piece }: { piece: Piece }) {
  const i18n = useI18n(), def = defOf(piece);
  return def ? <p className={`piece-kind rarity-${def.rarity}`}><span>{pieceKind(piece, i18n)}</span><span><i className="gem" />{i18n.t(`rarity.${def.rarity}`)}</span></p> : null;
}
/** Vrai pour ce qui servira à tous les tanks une fois débloqué. */
export const forAll = ({ kind, id }: Piece): boolean => (kind === 'card' ? CARDS[id]?.pool === 'neutral' : !!RELICS[id] && !RELICS[id].tank);
/** Vrai si l'élément appartient à ce tank ou se débloque avec lui. */
export const tiedTo = (id: string, tank: string): boolean => unlockedBy(id)?.tank === tank || RELICS[id]?.tank === tank || CARDS[id]?.pool === tank || TANKS[tank as keyof typeof TANKS]?.relic === id;
