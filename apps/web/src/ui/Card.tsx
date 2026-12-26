import { memo, useId, useMemo, useRef, type ButtonHTMLAttributes, type CSSProperties } from 'react';
import { STATUSES, type StatusId, cardBody, CARDS, CARD_TYPE_NAMES, CARD_TYPE_TEXTS, describeCard, KEYWORDS, plainText, termsIn, type CardInst, type DescribeCtx } from '@angle-mort/engine';
import { assetImage } from '../art/manifest.ts';
import { faultArt, features, planArt, shotArt, sprueArt } from '../art/cardArt.ts';
import { Icon, StatusIcon } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';
import { fitClass, ROOMY, useCardFit } from './cardFit.ts';
import { RichText, sameShape } from './RichText.tsx';
import { hideTips, useSideTip } from './tip.tsx';

export interface CardProps {
  card: Pick<CardInst, 'id' | 'up'> & Partial<CardInst>;
  /** Valeurs courantes en combat ; colorées si elles diffèrent de la carte. */
  live?: DescribeCtx;
  /** Version à laquelle se comparer (avant peinture) : ce qui change est coloré. */
  versus?: Pick<CardInst, 'id' | 'up'>;
  /** Sans texte de règles : petites tailles. */
  mini?: boolean;
  /** Coût courant s'il diffère. */
  cost?: number | 'X' | 'unplayable';
  className?: string;
  style?: CSSProperties;
}

const SPRUE = 'M12 14Q12 9 17 9H133Q138 9 138 14V194Q138 199 133 199H17Q12 199 12 194Z';

/** Boîte de maquette : épaisseur en perspective. */
const KitFrame = () => (
  <svg className="card-frame" viewBox="0 0 150 208" aria-hidden="true">
    <path d="M0 8L8 0H150L142 8Z" fill="#ffa160" /><path d="M142 8L150 0V200L142 208Z" fill="#a93406" /><path d="M0 8H142V208H0Z" fill="#f3f8f5" />
  </svg>
);
/** Cadre de grappe : tube de plastique bleu-gris, ou de la couleur de la peinture une fois peinte. */
export function SprueFrame({ painted, y }: { painted: boolean; /** Hauteur de la barre qui sépare l'image du texte. */ y: number }) {
  const [d, m, l] = painted ? ['#7a5006', '#d99b1c', '#ffe08a'] : ['#2f5561', '#7fa9b3', '#d5eaec'];
  const bar = `M12 ${y}H138`;
  return (
    <svg className="card-frame" viewBox="0 0 150 208" aria-hidden="true">
      <path d={`M14 ${y + 2}H136V197H14Z`} fill="#f6f5f0" />
      {[[d, 12], [m, 9.6]].map(([c, w]) => <g key={String(w)} fill="none" stroke={String(c)} strokeWidth={w} strokeLinejoin="round"><path d={SPRUE} /><path d={bar} /></g>)}
      <g fill="none" stroke={l} strokeWidth="2.600" strokeLinejoin="round" transform="translate(-1.500 -1.900)"><path d={SPRUE} /><path d={bar} /></g>
      {[[12, 199], [138, 199], [12, y], [138, y]].map(([x, y]) => <g key={`${x}${y}`}><circle cx={x} cy={y} r="7.600" fill={d} /><circle cx={x! - 0.4} cy={y! - 0.5} r="6.400" fill={m} /><circle cx={x! - 1.4} cy={y! - 2} r="2.300" fill={l} /></g>)}
    </svg>
  );
}

/**
 * Carte : boîte de maquette (tir), grappe à détacher (manœuvre), plan de montage (système), sachet raté (panne).
 * Tout est en `em`, la taille vient de --cw.
 */
export const Card = memo(function Card({ card, live, versus, mini, cost, className, style }: CardProps) {
  const { lang, l, t } = useI18n();
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const def = CARDS[card.id];
  const body = def ? cardBody(card) : null;
  const img = assetImage(`card/${card.id}`);
  const art = useMemo(() => {
    if (!def || img) return '';
    return def.type === 'shot' ? shotArt(def, card.up, uid) : def.type === 'maneuver' ? sprueArt(def, card.up) : def.type === 'system' ? planArt(def, card.up) : faultArt(def);
  }, [def, img, card.up, uid]);
  const text = def ? describeCard(card, lang, live) : '', root = useRef<HTMLDivElement>(null);
  const fit = useCardFit(root, def?.type ?? '', mini || !def ? null : plainText(text));
  if (!def || !body) return <div className={`card card-back ${className ?? ''}`} style={style} aria-label={t('card.hidden')}><Icon name="treasure" size="5em" /></div>;

  const old = versus ? cardBody(versus) : body, was = live ? describeCard(card, lang) : versus ? describeCard(versus, lang) : undefined;
  const base = was !== undefined && sameShape(was, text) ? was : undefined, name = l(def.name);
  const shown = cost ?? body.cost, cheaper = typeof shown === 'number' && typeof old.cost === 'number' && shown < old.cost, dearer = typeof shown === 'number' && typeof old.cost === 'number' && shown > old.cost;
  const f = features(body.effects);
  const box = def.type === 'maneuver' ? '0 0 132 97' : '0 0 150 112';
  const pens = live?.pen === undefined ? undefined : typeof live.pen === 'number' ? live.pen : live.pen[0];
  const pen = f.ops.has('shot') ? pens ?? f.pen : null, penWas = versus ? features(old.effects).pen : f.pen;
  return (
    <div ref={root} className={`card card-${def.type} rarity-${def.rarity} ${card.up ? 'painted' : 'bare'} ${mini ? 'mini' : ''} ${className ?? ''} ${mini ? '' : fitClass(fit)}`} style={style}>
      {def.type === 'maneuver' ? <SprueFrame painted={card.up} y={!mini && fit >= ROOMY ? 88 : 112} /> : def.type === 'shot' ? <KitFrame /> : <span className="card-sheet" />}
      <div className="card-art">{img ? <img src={img.src} alt="" draggable={false} loading="lazy" /> : <svg viewBox={box} preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: art }} />}</div>
      <div className="card-title"><span className={name.length > 21 ? 'xlong' : name.length > 14 ? 'long' : ''}>{name}</span><em className="card-type" aria-hidden="true">{l(CARD_TYPE_NAMES[def.type])}</em></div>
      {!mini && <div className="card-text"><p><RichText text={text} base={base} icons={false} /></p></div>}
      {shown !== 'unplayable' && <span className={`card-cost ${cheaper ? 'cheap' : dearer ? 'dear' : ''}`}><b>{shown}</b></span>}
      {pen !== null && <span className={`card-pen ${pen > penWas ? 'up' : pen < penWas ? 'down' : ''}`}><Icon name="pen" size="1.5em" />{pen}</span>}
      {card.up && <span className="card-brush"><Icon name="brush" size="2.1em" title={t('card.painted')} /></span>}
      <span className="card-rarity" aria-hidden="true" />
      <span className="sr">{l(CARD_TYPE_NAMES[def.type])}{card.up ? `, ${t('card.painted')}` : ''}, {shown === 'unplayable' ? t('card.unplayable') : t('card.cost', { n: shown })}. {mini ? plainText(text) : ''}</span>
    </div>
  );
});

/** Bouton qui porte une carte : au survol, chaque effet est expliqué à côté. */
export function CardBtn({ card, children, onClick, ...rest }: { card: Pick<CardInst, 'id' | 'up'> } & ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, unknown>) {
  const tip = useSideTip(() => <CardGlossary card={card} flavor={false} />);
  return <button type="button" {...rest} {...tip} onClick={(e) => { hideTips(); onClick?.(e); }}>{children}</button>;
}

/** Ce que fait chaque effet d'une carte. `flavor` : avec sa phrase d'ambiance. */
export function CardGlossary({ card, flavor = true }: { card: Pick<CardInst, 'id' | 'up'>; flavor?: boolean }) {
  const { lang, l } = useI18n();
  const def = CARDS[card.id];
  if (!def) return null;
  const ids = termsIn(describeCard(card, lang), lang);
  return (
    <dl className="glossary">
      <div><dt><i className={`type-dot type-${def.type}`} />{l(CARD_TYPE_NAMES[def.type])}</dt><dd>{l(CARD_TYPE_TEXTS[def.type])}</dd></div>
      {ids.map((id) => KEYWORDS[id] && <div key={id}><dt>{id in STATUSES && <StatusIcon id={id as StatusId} size={20} />}{l(KEYWORDS[id].name)}</dt><dd>{l(KEYWORDS[id].text)}</dd></div>)}
      {flavor && def.flavor && <div className="flavor"><dd>{l(def.flavor)}</dd></div>}
    </dl>
  );
}
