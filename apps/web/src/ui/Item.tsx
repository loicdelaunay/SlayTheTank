import { memo, useMemo } from 'react';
import { describePotion, describeRelic, KEYWORDS, keywordsIn, POTIONS, RELICS } from '@angle-mort/engine';
import { assetImage } from '../art/manifest.ts';
import { potionArt, relicArt } from '../art/cardArt.ts';
import { useI18n } from '../i18n/index.ts';
import { Modal } from './kit.tsx';
import { RichText } from './RichText.tsx';
import { Tip } from './tip.tsx';

export const RelicPic = memo(function RelicPic({ id }: { id: string }) {
  const img = assetImage(`relic/${id}`), def = RELICS[id];
  const art = useMemo(() => (img || !def ? '' : relicArt(def)), [img, def]);
  return img ? <img className="item-pic" src={img.src} alt="" draggable={false} loading="lazy" /> : <svg className="item-pic" viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />;
});
export const PotionPic = memo(function PotionPic({ id }: { id: string }) {
  const img = assetImage(`potion/${id}`), def = POTIONS[id];
  const art = useMemo(() => (img || !def ? '' : potionArt(def)), [img, def]);
  return img ? <img className="item-pic" src={img.src} alt="" draggable={false} loading="lazy" /> : <svg className="item-pic" viewBox="0 0 100 100" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />;
});

/** Contenu d'infobulle : nom, texte de règles, définitions citées. */
export function ItemInfo({ kind, id, glossary = true }: { kind: 'relic' | 'potion'; id: string; glossary?: boolean }) {
  const { lang, l, t } = useI18n();
  const def = kind === 'relic' ? RELICS[id] : POTIONS[id];
  if (!def) return null;
  const text = kind === 'relic' ? describeRelic(id, lang) : describePotion(id, lang);
  const flavor = 'flavor' in def ? def.flavor : undefined;
  return (
    <div className="item-info">
      <strong>{l(def.name)}</strong><small>{t(`rarity.${def.rarity}`)}</small>
      <p><RichText text={text} /></p>
      {glossary && keywordsIn(text, lang).slice(0, 3).map((k) => KEYWORDS[k] && <p key={k} className="item-kw"><b>{l(KEYWORDS[k].name)}</b> {l(KEYWORDS[k].text)}</p>)}
      {flavor && <p className="flavor">{l(flavor)}</p>}
    </div>
  );
}
/** Artefact en grand, avec ses règles. */
export function RelicZoom({ id, onClose }: { id: string; onClose: () => void }) {
  const { l } = useI18n();
  return <Modal title={l(RELICS[id]?.name)} onClose={onClose}><div className="potion-panel"><div className="potion-big"><RelicPic id={id} /></div><ItemInfo kind="relic" id={id} /></div></Modal>;
}
export function RelicChip({ id, count, used }: { id: string; count?: number; used?: boolean }) {
  const { l } = useI18n();
  const def = RELICS[id];
  if (!def) return null;
  return <Tip as="li" className={`relic ${used ? 'used' : ''}`} data-relic={id} label={l(def.name)} body={<ItemInfo kind="relic" id={id} />}><RelicPic id={id} />{count !== undefined && count > 0 && <b className="relic-n">{count}</b>}</Tip>;
}
