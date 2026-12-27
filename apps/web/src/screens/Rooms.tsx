/** Salles hors combat : carte, butin, trésor, marchand, repos, événement. */
import { useMemo, useState, type ReactNode } from 'react';
import { CARDS, describeEventOption, describeRunCond, eventOptions, EVENTS, POTIONS, RELICS, restHeal, restOptions, type CardInst, type Reward, type RunView, type ShopItem, styleOf } from '@angle-mort/engine';
import { assetImage } from '../art/manifest.ts';
import { Icon } from '../art/icons.tsx';
import { PART_IDS, part } from '../art/parts.ts';
import { Scene, type SceneKind } from '../art/scenes.tsx';
import { hash, pick } from '../art/svg.ts';
import { sfx } from '../audio/audio.ts';
import { SeatMark } from '../combat/UnitView.tsx';
import { roman, useI18n } from '../i18n/index.ts';
import { act, useGame } from '../store/game.ts';
import { useSettings } from '../store/settings.ts';
import { HelpBody } from './Help.tsx';
import { Card, CardBtn, CardGlossary } from '../ui/Card.tsx';
import { CardZoom } from '../ui/CardGrid.tsx';
import { AwayBanner, Bubbles, SignalPad } from '../ui/coop.tsx';
import { ItemInfo, PotionPic, RelicPic } from '../ui/Item.tsx';
import { Btn, Modal } from '../ui/kit.tsx';
import { AllyCursors } from '../ui/AllyCursors.tsx';
import { Key } from '../ui/optionKeys.tsx';
import { PendingPanel } from '../ui/PendingPanel.tsx';
import { RichText } from '../ui/RichText.tsx';
import { RunBar } from '../ui/RunBar.tsx';
import { PHONE, useMedia } from '../ui/useMedia.ts';
import { MapLegend, RunMap } from './RunMap.tsx';

const me = (v: RunView) => v.players.find((p) => p.id === v.you)!;
const asCard = (id: string, up = false): CardInst => ({ uid: id, id, up });

function Shell({ view, kind, children, next, note, className }: { view: RunView; kind: SceneKind; children: ReactNode; next?: ReactNode; note?: string | undefined; className?: string }) {
  const { t } = useI18n();
  const p = me(view), waiting = useGame((s) => s.waiting.length > 0), coop = view.players.length > 1, cursors = useSettings((s) => s.cursors);
  const late = view.players.filter((x) => !x.done && x.id !== view.you);
  const seats = view.players.map((x, index) => ({ id: x.id, name: x.name, index }));
  return (
    <div className={`room room-${kind} ${className ?? ''}`}>
      <Scene act={view.act} kind={kind === 'map' ? 'rest' : kind} />
      <RunBar view={view} />
      {coop && <AwayBanner />}
      <main className="room-main">{children}{kind !== 'reward' && kind !== 'treasure' && <Waiting p={p} busy={waiting} />}</main>
      {kind !== 'map' && (
        <footer className="room-foot">
          {coop && <SignalPad />}
          {p.done ? <p className="room-wait sheet" role="status">{t('room.waiting', { names: late.map((x) => x.name).join(', ') })}</p> : <>
            {note && <p className="room-note">{note}</p>}
            {next ?? <Btn kind="arrow" data-next={note ? undefined : ''} busy={waiting} disabled={!!p.pending} onClick={() => act({ t: 'continue' })}>{t('room.continue')}</Btn>}
          </>}
        </footer>
      )}
      {coop && <Bubbles seats={seats} />}
      {coop && cursors && <AllyCursors seats={seats} you={view.you} cardName={() => ''} />}
      {p.pending && <PendingPanel key={p.pending.id} pending={p.pending} />}
    </div>
  );
}

/** Proposé une seule fois, avant la première salle. */
function FirstTime() {
  const { t } = useI18n(), { seenHelp, set } = useSettings(), [open, setOpen] = useState(false);
  if (seenHelp && !open) return null;
  return (
    <div className="first-time"><p>{t('help.firstTime')}</p><Btn small kind="red" onClick={() => { set({ seenHelp: true }); setOpen(true); }}>{t('help.title')}</Btn><Btn small kind="plain" onClick={() => set({ seenHelp: true })}>{t('help.later')}</Btn>
      {open && <Modal wide title={t('help.title')} onClose={() => setOpen(false)}><HelpBody /></Modal>}
    </div>
  );
}

export function MapRoom({ view }: { view: RunView }) {
  const { t } = useI18n();
  const p = me(view), coop = view.players.length > 1, voted = view.players.filter((x) => x.vote).length, phone = useMedia(PHONE);
  return (
    <Shell view={view} kind="map">
      <div className="map-room">
        <header className="map-head sheet"><h1>{t('map.title', { act: roman(view.act) })}<small>{t(`map.place${view.act}`)}</small></h1><p>{coop ? (p.vote ? t('map.voted', { n: voted, max: view.players.length }) : t(phone ? 'map.voteShort' : 'map.vote')) : t('map.choose')}</p>
          {coop && <ul className="map-crew">{view.players.map((x, i) => <li key={x.id}><SeatMark i={i} />{x.name}<span><Icon name="heart" size="1.1em" />{x.hp}<i>/{x.maxHp}</i></span></li>)}</ul>}
          {coop && <SignalPad />}
          {view.totalFloors === 0 && <FirstTime />}
          <MapLegend /></header>
        <RunMap view={view} />
      </div>
    </Shell>
  );
}

function Loot({ r, index, full, busy, nth }: { r: Reward; index: number; full: boolean; busy: boolean; nth?: number }) {
  const { t, l } = useI18n();
  const id = r.ids?.[0];
  const take = (): void => { sfx(r.kind === 'scrap' ? 'coin' : 'relic'); act({ t: 'takeReward', index }); };
  const blocked = r.kind === 'potion' && full;
  return (
    <li className={`loot ${r.taken ? 'taken' : ''}`}>
      <span className="loot-pic">{r.kind === 'scrap' ? <Icon name="scrap" size="70%" /> : r.kind === 'potion' && id ? <PotionPic id={id} /> : id ? <RelicPic id={id} /> : null}</span>
      <div className="loot-text">{r.kind === 'scrap' ? <><strong>{t('reward.scrap', { n: r.n ?? 0 })}</strong></> : id ? <ItemInfo kind={r.kind === 'potion' ? 'potion' : 'relic'} id={id} glossary={false} /> : null}{blocked && !r.taken && <small className="bad">{t('reward.full')}</small>}</div>
      <Btn small data-key={nth} kind={r.taken ? 'plain' : 'red'} disabled={r.taken || blocked || busy} onClick={take} aria-label={r.taken ? undefined : t('reward.takeAria', { name: r.kind === 'scrap' ? t('run.scrap') : l((r.kind === 'potion' ? POTIONS : RELICS)[id ?? '']?.name) })}>{t(r.taken ? 'reward.taken' : 'reward.take')}</Btn>{!r.taken && !blocked && <Key n={nth} />}
    </li>
  );
}

/** Ravitaillements gagnés les mains pleines : ils restent dans la salle jusqu'à ce qu'on leur fasse une place. */
function Waiting({ p, busy }: { p: RunView['players'][number]; busy: boolean }) {
  const { t } = useI18n();
  if (p.done || !p.rewards?.some((r) => !r.taken)) return null;
  return <section className="crate sheet waiting"><h2>{t('reward.waiting')}</h2><ul>{p.rewards.map((r, i) => <Loot key={i} r={r} index={i} full={!p.potions.includes(null)} busy={busy} />)}</ul></section>;
}

/** Style de deck que cette carte sert. */
function StyleTag({ id }: { id: string }) {
  const { l } = useI18n(), style = styleOf(id);
  return style ? <span className="style-tag">{l(style.name)}</span> : null;
}
function CardChoice({ r, index, busy, from }: { r: Reward; index: number; busy: boolean; /** Raccourci avant la première carte. */ from: number }) {
  const { t, l } = useI18n();
  const [sel, setSel] = useState<number | null>(null), phone = useMedia(PHONE);
  if (r.taken) return null;
  const chosen = sel === null ? undefined : r.ids?.[sel];
  const take = chosen === undefined || sel === null ? null : <Btn kind="red" data-confirm="" busy={busy} icon="cards" onClick={() => { sfx('deal'); act({ t: 'takeReward', index, pick: sel }); }}>{t('reward.takeCard', { name: l(CARDS[chosen]?.name) })}</Btn>;
  return (
    <><section className="reward-cards" aria-label={t('reward.pickCard')}>
      <h2>{t('reward.pickCard')}</h2>
      <ul>{(r.ids ?? []).map((id, i) => <li key={id}><CardBtn card={asCard(id, r.upgraded?.[i])} data-key={from + i + 1} className={`card-btn ${sel === i ? 'picked' : ''}`} aria-pressed={sel === i} onClick={() => { sfx('card'); setSel(sel === i ? null : i); }}><Card card={asCard(id, r.upgraded?.[i])} /><Key n={from + i + 1} /></CardBtn><StyleTag id={id} /></li>)}</ul>
      <div className="reward-confirm">{chosen === undefined || phone ? <p>{t(phone ? 'reward.cardHintPhone' : 'reward.cardHint')}</p> : <><CardGlossary card={asCard(chosen, r.upgraded?.[sel ?? 0])} />{take}</>}</div>
    </section>
    {/* Téléphone : trop petit pour lire sur place, on choisit la carte en grand. */}
    {phone && chosen !== undefined && <CardZoom card={asCard(chosen, r.upgraded?.[sel ?? 0])} onClose={() => setSel(null)} action={take} />}</>
  );
}
function BossRelics({ r, index, busy, from }: { r: Reward; index: number; busy: boolean; from: number }) {
  const { t } = useI18n();
  if (r.taken) return null;
  return (
    <section className="reward-boss" aria-label={t(r.kind === 'gun' ? 'reward.pickGun' : 'reward.pickRelic')}><h2>{t(r.kind === 'gun' ? 'reward.pickGun' : 'reward.pickRelic')}</h2>
      <ul>{(r.ids ?? []).map((id, i) => <li key={id} className="sheet"><RelicPic id={id} /><ItemInfo kind="relic" id={id} glossary={false} /><Btn kind="red" small data-key={from + i + 1} busy={busy} onClick={() => { sfx('relic'); act({ t: 'takeReward', index, pick: i }); }}>{t('reward.choose')}</Btn><Key n={from + i + 1} /></li>)}</ul>
    </section>
  );
}
const useBusy = (): boolean => useGame((s) => s.waiting.length > 0);

export function RewardRoom({ view, treasure }: { view: RunView; treasure?: boolean }) {
  const { t } = useI18n();
  const p = me(view), busy = useBusy(), full = !p.potions.includes(null), rewards = p.rewards ?? [];
  const left = rewards.filter((r) => !r.taken).length;
  const simple = rewards.map((r, i) => ({ r, i })).filter(({ r }) => r.kind !== 'card' && r.kind !== 'bossRelic' && r.kind !== 'gun');
  /** Raccourcis déjà pris par ce qui précède : le butin simple, puis chaque choix. */
  const before = (at: number): number => simple.length + rewards.slice(0, at).reduce((n, r) => n + (r.kind === 'card' || r.kind === 'bossRelic' || r.kind === 'gun' ? r.ids?.length ?? 0 : 0), 0);
  return (
    <Shell view={view} kind={treasure ? 'treasure' : 'reward'} note={left > 0 ? t('reward.left', { n: left }) : undefined}>
      <div className={`reward ${rewards.some((r) => (r.kind === 'card' || r.kind === 'bossRelic' || r.kind === 'gun') && !r.taken) ? '' : 'narrow'}`}>
        <section className="crate sheet"><h1>{t(treasure ? 'reward.treasure' : 'reward.title')}</h1>{treasure && <BigPart id="box" />}<ul>{simple.map(({ r, i }, k) => <Loot key={i} r={r} index={i} full={full} busy={busy} nth={k + 1} />)}</ul>{!rewards.length && <p>{t('reward.nothing')}</p>}</section>
        {rewards.map((r, i) => r.kind === 'card' ? <CardChoice key={i} r={r} index={i} busy={busy} from={before(i)} /> : r.kind === 'bossRelic' || r.kind === 'gun' ? <BossRelics key={i} r={r} index={i} busy={busy} from={before(i)} /> : null)}
      </div>
    </Shell>
  );
}

const BigPart = ({ id, color }: { id: Parameters<typeof part>[0]; color?: string }) => <svg className="big-part" viewBox="-6 -8 114 96" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `<g filter="url(#am-kit)">${part(id, true, color)}</g>` }} />;

function Price({ item, scrap }: { item: ShopItem; scrap: number }) {
  const { t } = useI18n();
  return <span className={`price ${item.sale ? 'sale' : ''} ${scrap < item.price ? 'poor' : ''}`}><Icon name="scrap" size="1.2em" />{item.price}{item.sale && <i>{t('shop.sale')}</i>}</span>;
}
export function ShopRoom({ view }: { view: RunView }) {
  const { t, l } = useI18n();
  const p = me(view), busy = useBusy(), [open, setOpen] = useState<number | null>(null);
  const items = (p.shop ?? []).map((item, i) => ({ item, i }));
  const of = (k: ShopItem['kind']) => items.filter((x) => x.item.kind === k);
  const chosen = open === null ? null : p.shop?.[open] ?? null, full = !p.potions.includes(null);
  const buy = (i: number): void => { sfx('coin'); act({ t: 'buy', index: i }); setOpen(null); };
  const name = (it: ShopItem): string => it.kind === 'card' ? l(CARDS[it.id ?? '']?.name) : it.kind === 'relic' ? l(RELICS[it.id ?? '']?.name) : it.kind === 'potion' ? l(POTIONS[it.id ?? '']?.name) : t('shop.remove');
  const why = !chosen ? null : chosen.price > p.scrap ? t('err.not-enough-scrap') : chosen.kind === 'potion' && full ? t('reward.full') : null;
  const ware = ({ item, i }: { item: ShopItem; i: number }): ReactNode => (
    <li key={i} className={`ware ware-${item.kind} ${item.sold ? 'sold' : ''}`}>
      {item.kind === 'card' && item.id ? <CardBtn card={asCard(item.id, item.upgraded)} disabled={item.sold} data-key={i + 1} className="card-btn" onClick={() => { sfx('click'); setOpen(i); }} aria-label={item.sold ? t('shop.sold') : t('shop.wareAria', { name: name(item), n: item.price })}><Card card={asCard(item.id, item.upgraded)} /></CardBtn>
        : <button type="button" disabled={item.sold} data-key={i + 1} className="card-btn" onClick={() => { sfx('click'); setOpen(i); }} aria-label={item.sold ? t('shop.sold') : t('shop.wareAria', { name: name(item), n: item.price })}>
          {item.kind === 'relic' && item.id ? <RelicPic id={item.id} /> : item.kind === 'potion' && item.id ? <PotionPic id={item.id} /> : <BigPart id="knife" />}
        </button>}
      {!item.sold && <Key n={i + 1} />}
      {item.kind !== 'card' && <span className="ware-name">{name(item)}</span>}
      {item.sold ? <span className="price gone">{t('shop.sold')}</span> : <Price item={item} scrap={p.scrap} />}
    </li>
  );
  return (
    <Shell view={view} kind="shop">
      <div className="shop"><h1 className="shop-sign sheet">{t('room.shop')}<small>{t('shop.purse', { n: p.scrap })}</small></h1>
        <ul className="shelf shelf-cards" aria-label={t('shop.cards')}>{of('card').map(ware)}</ul>
        <div className="shelf-pair">
          <ul className="shelf" aria-label={t('run.relics')}>{of('relic').map(ware)}</ul>
          <ul className="shelf" aria-label={t('run.supplies')}>{of('potion').map(ware)}</ul>
          <ul className="shelf" aria-label={t('shop.remove')}>{of('remove').map(ware)}</ul>
        </div>
      </div>
      {chosen && open !== null && (
        <Modal title={name(chosen)} onClose={() => setOpen(null)} className="zoom">
          <div className="zoom-in">
            <div className="ware-big">{chosen.kind === 'card' && chosen.id ? <Card card={asCard(chosen.id, chosen.upgraded)} /> : chosen.kind === 'relic' && chosen.id ? <RelicPic id={chosen.id} /> : chosen.kind === 'potion' && chosen.id ? <PotionPic id={chosen.id} /> : <BigPart id="knife" />}</div>
            <div>{chosen.kind === 'card' && chosen.id ? <CardGlossary card={asCard(chosen.id, chosen.upgraded)} /> : chosen.kind === 'relic' || chosen.kind === 'potion' ? <ItemInfo kind={chosen.kind} id={chosen.id ?? ''} /> : <p>{t('shop.removeText')}</p>}
              <Btn kind="red" data-confirm="" busy={busy} disabled={!!why} onClick={() => buy(open)} icon="scrap">{t('shop.buy', { n: chosen.price })}</Btn>{why && <p className="bad">{why}</p>}</div>
          </div>
        </Modal>
      )}
    </Shell>
  );
}

export function RestRoom({ view }: { view: RunView }) {
  const { t } = useI18n();
  const p = me(view), busy = useBusy(), open = restOptions(p), done = p.rest?.done, heal = Math.min(restHeal(p), p.maxHp - p.hp);
  const all: { id: 'repair' | 'paint' | 'scavenge'; art: Parameters<typeof part>[0]; snd: 'heal' | 'paint' | 'coin' }[] = [{ id: 'repair', art: 'wrench', snd: 'heal' }, { id: 'paint', art: 'pot', snd: 'paint' }, { id: 'scavenge', art: 'coin', snd: 'coin' }];
  return (
    <Shell view={view} kind="rest" note={done ? undefined : t('rest.note')}>
      <div className="rest"><h1 className="sheet room-title">{t('rest.title')}</h1>
        <ul className="rest-options">{all.map((o) => {
          const can = open.includes(o.id);
          return <li key={o.id} data-anchor={`o:${o.id}`}><button type="button" data-key={all.indexOf(o) + 1} className={`rest-opt sheet ${done === o.id ? 'chosen' : ''}`} disabled={!can || busy} onClick={() => { sfx(o.snd); act({ t: 'rest', option: o.id }); }}><BigPart id={o.art} /><strong className="wide">{t(`rest.${o.id}`)}</strong><span>{o.id === 'repair' && heal === 0 ? t('rest.repairFull', { max: p.maxHp }) : t(`rest.${o.id}Text`, { n: heal, hp: p.hp, max: p.maxHp })}</span>{!can && !done && <em>{t(`rest.${o.id}No`)}</em>}{can && <Key n={all.indexOf(o) + 1} />}</button></li>;
        })}</ul>
        {done && <p className="sheet room-title" role="status">{t(`rest.${done as 'repair'}Done`)}</p>}
      </div>
    </Shell>
  );
}

const EventPic = ({ id }: { id: string }) => {
  const img = assetImage(`event/${id}`);
  const art = useMemo(() => {
    const h = hash(id), a = pick(PART_IDS, h), b = pick(PART_IDS, h + 5 + (h % 13)), c = pick(PART_IDS, h + 21 + (h % 9)), tone = pick(['#2b5c86', '#7a3b2a', '#3f6b4d', '#6b4a72', '#8a5a2a'], h >> 3);
    return `<rect width="320" height="240" fill="${tone}"/><path d="M0 150Q90 126 170 146T320 134V240H0Z" fill="#000" opacity=".28"/><circle cx="160" cy="104" r="86" fill="#ffe9b0" opacity=".22"/><circle cx="160" cy="104" r="56" fill="#ffe9b0" opacity=".25"/><g filter="url(#am-kit)"><g transform="translate(72 44) scale(1.76)">${part(a, true)}</g><g transform="translate(8 150) scale(.8)">${part(b, true)}</g><g transform="translate(228 146) scale(.84)">${part(c, true)}</g></g>`;
  }, [id]);
  return <div className="event-pic">{img ? <img src={img.src} alt="" /> : <svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMid slice" aria-hidden="true" dangerouslySetInnerHTML={{ __html: art }} />}</div>;
};
export function EventRoom({ view }: { view: RunView }) {
  const { t, l, lang } = useI18n();
  const p = me(view), busy = useBusy(), def = p.event ? EVENTS[p.event.id] : undefined;
  const chosen = p.event?.chosen, open = new Set(def ? eventOptions(p) : []);
  if (!def) return <Shell view={view} kind="event"><div className="event sheet"><p>{t('event.gone')}</p></div></Shell>;
  return (
    <Shell view={view} kind="event" next={chosen === undefined ? <span /> : undefined}>
      <article className="event sheet"><EventPic id={def.id} />
        <div className="event-body"><h1>{l(def.title)}</h1>
          {chosen === undefined ? <><p className="event-text">{l(def.text)}</p>
            <ul className="event-options">{def.options.map((o, i) => { const text = describeEventOption(o, lang); return <li key={i} data-anchor={`o:${i}`}><button type="button" data-key={i + 1} disabled={!open.has(i) || busy} onClick={() => { sfx('click'); act({ t: 'event', option: i }); }}><strong>{l(o.label)}</strong>{text && <span><RichText text={text} /></span>}{!open.has(i) && o.if && <em><Icon name="lock" size="1.1em" /> {describeRunCond(o.if, lang)}</em>}{open.has(i) && <Key n={i + 1} />}</button></li>; })}</ul></>
            : <><p className="event-text">{l(p.event?.outcome)}</p></>}
        </div>
      </article>
    </Shell>
  );
}
