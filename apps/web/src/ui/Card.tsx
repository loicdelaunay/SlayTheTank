import { memo, useId, useMemo, useRef, type CSSProperties } from 'react';
import { cardBody, CARDS, CARD_TYPE_NAMES, describeCard, KEYWORDS, keywordsIn, plainText, type CardInst, type DescribeCtx } from '@angle-mort/engine';
import { assetImage } from '../art/manifest.ts';
import { faultArt, features, planArt, shotArt, sprueArt } from '../art/cardArt.ts';
import { Icon } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';
import { fitClass, ROOMY, useCardFit } from './cardFit.ts';
import { RichText, sameShape } from './RichText.tsx';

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

const FRAME_COLORS = ['#b3281a', '#8a2a12', '#2c5f7d', '#7a5a1a', '#3f5f3a', '#7a3b16'];
const colorOf = (id: string): string => { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return FRAME_COLORS[h % FRAME_COLORS.length] ?? '#b3281a'; };
const SPRUE = 'M12 14Q12 9 17 9H133Q138 9 138 14V194Q138 199 133 199H17Q12 199 12 194Z';

/** Boîte de maquette : épaisseur en perspective. */
function KitFrame({ color }: { color: string }) {
  return (
    <svg className="card-frame" viewBox="0 0 150 208" aria-hidden="true">
      <path d="M0 8L8 0H150L142 8Z" fill={color} /><path d="M0 8L8 0H150L142 8Z" fill="#fff" opacity=".42" />
      <path d="M142 8L150 0V200L142 208Z" fill={color} /><path d="M142 8L150 0V200L142 208Z" fill="#000" opacity=".5" />
      <path d="M0 8H142V208H0Z" fill="#f6f5f0" />
    </svg>
  );
}
/** Cadre de grappe : tube de plastique gris, ou de la couleur de la peinture une fois peinte. */
export function SprueFrame({ painted, y }: { painted: boolean; /** Hauteur de la barre qui sépare l'image du texte. */ y: number }) {
  const [d, m, l] = painted ? ['#7a5006', '#d99b1c', '#ffe08a'] : ['#555a5e', '#9aa1a3', '#dcdedf'];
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
    <div ref={root} className={`card card-${def.type} rarity-${def.rarity} ${card.up ? 'painted' : 'bare'} ${mini ? 'mini' : ''} ${className ?? ''} ${mini ? '' : fitClass(fit)}`} style={{ ...style, '--box': colorOf(def.id) } as CSSProperties}>
      {def.type === 'maneuver' ? <SprueFrame painted={card.up} y={!mini && fit >= ROOMY ? 88 : 112} /> : def.type === 'shot' ? <KitFrame color={colorOf(def.id)} /> : <span className="card-sheet" />}
      <div className="card-art">{img ? <img src={img.src} alt="" draggable={false} loading="lazy" /> : <svg viewBox={box} preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: art }} />}</div>
      <div className="card-title"><span className={name.length > 21 ? 'xlong' : name.length > 14 ? 'long' : ''}>{name}</span></div>
      {!mini && <div className="card-text"><p><RichText text={text} base={base} icons={false} /></p></div>}
      {shown !== 'unplayable' && <span className={`card-cost ${cheaper ? 'cheap' : dearer ? 'dear' : ''}`}><Medal /><b>{shown}</b></span>}
      {pen !== null && <span className={`card-pen ${pen > penWas ? 'up' : pen < penWas ? 'down' : ''}`}><Icon name="pen" size="1.5em" />{pen}</span>}
      {card.up && <span className="card-brush"><Icon name="brush" size="2.1em" title={t('card.painted')} /></span>}
      <span className="card-rarity" aria-hidden="true" />
      <span className="sr">{l(CARD_TYPE_NAMES[def.type])}{card.up ? `, ${t('card.painted')}` : ''}, {shown === 'unplayable' ? t('card.unplayable') : t('card.cost', { n: shown })}. {mini ? plainText(text) : ''}</span>
    </div>
  );
});

const Medal = () => (
  <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M38.6 20L36.8 22.400L37.800 25.200L35.500 27.100L35.600 30.100L32.800 31.100L32.200 34.100L29.200 34.300L27.700 36.900L24.800 36.300L22.600 38.400L20 37L17.400 38.400L15.200 36.300L12.300 36.900L10.800 34.300L7.800 34.100L7.200 31.100L4.400 30.100L4.500 27.100L2.200 25.200L3.200 22.400L1.400 20L3.200 17.600L2.200 14.800L4.500 12.900L4.400 9.900L7.200 8.900L7.800 5.900L10.800 5.700L12.300 3.100L15.200 3.700L17.400 1.600L20 3L22.600 1.600L24.800 3.700L27.700 3.100L29.200 5.700L32.200 5.900L32.800 8.900L35.600 9.900L35.500 12.900L37.800 14.800L36.800 17.600Z" fill="#b97c0e" /><circle cx="20" cy="20" r="16" fill="#e9a91f" /><path d="M8 14a13.500 13.500 0 0 1 14 -8" stroke="#ffe7a6" strokeWidth="2.600" fill="none" strokeLinecap="round" /><circle className="medal-in" cx="20" cy="20" r="12" fill="#ffc53d" stroke="#8a5a06" /></svg>
);

/** Définitions des mots-clés d'une carte, à côté de son agrandissement. */
export function CardGlossary({ card }: { card: Pick<CardInst, 'id' | 'up'> }) {
  const { lang, l } = useI18n();
  const def = CARDS[card.id];
  if (!def) return null;
  const ids = keywordsIn(describeCard(card, lang), lang);
  if (!ids.length && !def.flavor) return null;
  return (
    <dl className="glossary">
      {ids.map((id) => KEYWORDS[id] && <div key={id}><dt>{l(KEYWORDS[id].name)}</dt><dd>{l(KEYWORDS[id].text)}</dd></div>)}
      {def.flavor && <div className="flavor"><dd>{l(def.flavor)}</dd></div>}
    </dl>
  );
}
