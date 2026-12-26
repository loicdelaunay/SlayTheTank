/** Collection et historique. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CARDS, describeEnemyTraits, describeMove, ENEMIES, POTIONS, RELICS, TANK_IDS, TANKS, unlockedBy, type CardDef, type CardPool, type EnemyDef, type TankId } from '@angle-mort/engine';
import type { Collection, HistoryRun } from '@angle-mort/server/protocol';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic } from '../audio/audio.ts';
import { roman, useI18n } from '../i18n/index.ts';
import { api } from '../net/api.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { Card, CardBtn } from '../ui/Card.tsx';
import { CardGrid, CardZoom, sortCards } from '../ui/CardGrid.tsx';
import { ItemInfo, PotionPic, RelicPic } from '../ui/Item.tsx';
import { LevelLine } from '../ui/level.tsx';
import { LockedCard, PiecePic, PieceZoom, tiedTo } from '../ui/Piece.tsx';
import { Workshop } from '../ui/Workshop.tsx';
import { isNamed, lockOf, xpOf, type Lock, type Piece } from '../progress.ts';
import { Btn, Choice, Empty, Modal, Sheet, Spinner } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';
import { RichText } from '../ui/RichText.tsx';
import { duration, encounterName, StatTable } from './End.tsx';

type Tab = 'cards' | 'relics' | 'potions' | 'enemies';
const POOLS: CardPool[] = [...TANK_IDS, 'neutral', 'malus'];

export function CollectionPage() {
  const { t, l, lang } = useI18n(), me = useSession((s) => s.me);
  const [tab, setTab] = useState<Tab>('cards'), [pool, setPool] = useState<CardPool>('casemate'), [data, setData] = useState<Collection | null>(null);
  const [owner, setOwner] = useState<TankId | 'all'>('all'), [locked, setLocked] = useState<Piece | null>(null), [bench, setBench] = useState<TankId | null>(null);
  const [card, setCard] = useState<CardDef | null>(null), [foe, setFoe] = useState<EnemyDef | null>(null), [item, setItem] = useState<{ kind: 'relic' | 'potion'; id: string } | null>(null);
  useEffect(() => { playMusic('menu'); if (me) api.collection().then(setData, () => undefined); }, [me]);
  const seen = useMemo(() => ({ cards: new Set(data?.cards), relics: new Set(data?.relics), potions: new Set(data?.potions), enemies: new Set(data?.enemies) }), [data]);
  const cards = useMemo(() => sortCards(Object.values(CARDS).filter((c) => c.pool === pool || (pool === 'malus' && c.pool === 'token')).map((c) => ({ id: c.id, up: false }))), [pool]);
  const count = (k: Tab, all: number): string => (me ? `${seen[k].size}/${all}` : String(all));
  // Sans compte, rien n'est grisé : la collection sert de vitrine.
  const known = (k: Tab, id: string): boolean => !me || seen[k].has(id);
  const lockFor = (id: string): Lock | undefined => (me ? lockOf(id, me.xp) : undefined), named = (at: Lock): boolean => isNamed(at, xpOf(me?.xp, at.tank));
  const where = (at: Lock): string => t('bench.where', { n: at.level, tank: l(TANKS[at.tank].name) }), poolTank = TANK_IDS.find((x) => x === pool);
  const relics = owner === 'all' ? Object.values(RELICS) : Object.values(RELICS).filter((r) => tiedTo(r.id, owner)).sort((a, b) => (unlockedBy(a.id)?.level ?? 0) - (unlockedBy(b.id)?.level ?? 0));
  return (
    <Page title={t('collection.title')} wide className="page-coll">
      <Sheet className="coll">
        <Choice hideLabel label={t('collection.title')} value={tab} onChange={setTab} options={[{ value: 'cards', label: `${t('collection.cards')} ${count('cards', Object.keys(CARDS).length)}` }, { value: 'relics', label: `${t('run.relics')} ${count('relics', Object.keys(RELICS).length)}` }, { value: 'potions', label: `${t('run.supplies')} ${count('potions', Object.keys(POTIONS).length)}` }, { value: 'enemies', label: `${t('collection.enemies')} ${count('enemies', Object.keys(ENEMIES).length)}` }]} />
        <p className="note">{t(me ? 'collection.legend' : 'collection.login')}</p>
        {tab === 'cards' && <><Choice hideLabel label={t('collection.pool')} value={pool} onChange={setPool} options={POOLS.map((p) => ({ value: p, label: p in TANKS ? l(TANKS[p as TankId].name) : t(p === 'neutral' ? 'collection.neutral' : 'collection.malus') }))} />
          {me && poolTank && <div className="coll-lvl"><LevelLine xp={xpOf(me.xp, poolTank)} /><Btn small icon="brush" onClick={() => setBench(poolTank)}>{t('bench.open')}</Btn></div>}
          <ul className="card-grid">{cards.map((c) => { const lock = lockFor(c.id);
            return lock ? <li key={c.id}><button type="button" className="card-btn" aria-label={`${named(lock) ? l(CARDS[c.id]?.name) : t('bench.mystery')}. ${where(lock)}`} onClick={() => setLocked({ kind: 'card', id: c.id })}><LockedCard id={c.id} lock={lock} named={named(lock)} /></button></li>
              : <li key={c.id} className={known('cards', c.id) ? '' : 'unseen'}><CardBtn card={c} className="card-btn" onClick={() => setCard(CARDS[c.id] ?? null)}><Card card={c} /></CardBtn></li>; })}</ul></>}
        {tab === 'relics' && <><Choice hideLabel label={t('collection.owner')} value={owner} onChange={setOwner} options={[{ value: 'all', label: t('collection.all') }, ...TANK_IDS.map((x) => ({ value: x, label: l(TANKS[x].name) }))]} />
          <ul className="item-grid">{relics.map((r) => { const lock = lockFor(r.id);
            return lock ? <li key={r.id} className="item-locked"><button type="button" aria-label={`${named(lock) ? l(r.name) : t('bench.mystery')}. ${where(lock)}`} onClick={() => setLocked({ kind: 'relic', id: r.id })}><span className="item-pic"><PiecePic piece={{ kind: 'relic', id: r.id }} painted={false} /></span><span>{named(lock) ? l(r.name) : '?'}</span><small><Icon name="lock" size={15} />{where(lock)}</small></button></li>
              : <li key={r.id} className={known('relics', r.id) ? '' : 'unseen'}><button type="button" onClick={() => setItem({ kind: 'relic', id: r.id })}><RelicPic id={r.id} /><span>{l(r.name)}</span></button></li>; })}</ul></>}
        {tab === 'potions' && <ul className="item-grid">{Object.values(POTIONS).map((r) => <li key={r.id} className={known('potions', r.id) ? '' : 'unseen'}><button type="button" onClick={() => setItem({ kind: 'potion', id: r.id })}><PotionPic id={r.id} /><span>{l(r.name)}</span></button></li>)}</ul>}
        {tab === 'enemies' && ([1, 2, 3] as const).map((a) => <section key={a}><h2>{t('map.title', { act: roman(a) })}</h2><ul className="foe-grid">{Object.values(ENEMIES).filter((e) => e.act === a).map((e) => <li key={e.id} className={known('enemies', e.id) ? '' : 'unseen'}><button type="button" onClick={() => setFoe(e)}><TankSprite look={e.look} asset={`enemy/${e.id}`} flip /><span>{l(e.name)}</span>{e.tier !== 'normal' && e.tier !== 'minion' && <Icon name={e.tier === 'boss' ? 'boss' : 'elite'} size={22} title={t(e.tier === 'boss' ? 'room.boss' : 'room.elite')} />}</button></li>)}</ul></section>)}
      </Sheet>
      {locked && <PieceZoom piece={locked} xp={me?.xp} onClose={() => setLocked(null)} />}
      {bench && <Workshop tank={bench} xp={me?.xp} onClose={() => setBench(null)} />}
      {card && <CardZoom card={{ id: card.id, up: false }} onClose={() => setCard(null)} />}
      {item && <Modal title={l((item.kind === 'relic' ? RELICS : POTIONS)[item.id]?.name)} onClose={() => setItem(null)}><div className="potion-panel"><div className="potion-big">{item.kind === 'relic' ? <RelicPic id={item.id} /> : <PotionPic id={item.id} />}</div><ItemInfo kind={item.kind} id={item.id} /></div></Modal>}
      {foe && <Modal title={l(foe.name)} onClose={() => setFoe(null)}><div className="foe-sheet"><TankSprite look={foe.look} asset={`enemy/${foe.id}`} flip ground /><ul className="spec-stats"><li><Icon name="heart" size={22} /><b>{foe.hp[0]}–{foe.hp[1]}</b></li><li><Icon name="armor" size={22} /><b>{foe.armor}</b></li></ul>{describeEnemyTraits(foe, lang) && <p><RichText text={describeEnemyTraits(foe, lang)} /></p>}<h3>{t('collection.moves')}</h3><dl className="glossary">{foe.moves.map((m) => <div key={m.id}><dt>{l(m.name)}</dt><dd><RichText text={describeMove(m, lang)} /></dd></div>)}</dl></div></Modal>}
    </Page>
  );
}

export function HistoryPage() {
  const i18n = useI18n(), { t, l, lang } = i18n;
  const [runs, setRuns] = useState<HistoryRun[] | null>(null), [more, setMore] = useState(true), [open, setOpen] = useState<HistoryRun | null>(null), [failed, setFailed] = useState(false);
  const load = useCallback((before?: string) => api.history(before).then((r) => { setRuns((old) => [...(before ? old ?? [] : []), ...r.runs]); setMore(r.runs.length >= 20); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { playMusic('menu'); void load(); }, [load]);
  return (
    <Page title={t('history.title')} wide>
      <Sheet className="hist">
        {failed ? <Empty icon="plug"><p>{t('err.network')}</p><Btn onClick={() => void load()}>{t('ui.retry')}</Btn></Empty> : !runs ? <Spinner label={t('ui.loading')} /> : runs.length === 0 ? <Empty icon="medal"><p>{t('history.empty')}</p><Btn kind="arrow" onClick={() => go('/play')}>{t('title.solo')}</Btn></Empty> : <>
          <ul className="hist-list">{runs.map((r) => <li key={r.id}><button type="button" onClick={() => setOpen(r)}><span className="hist-tank"><TankSprite look={TANKS[r.tank].look} asset={`tank/${r.tank}`} /></span><span className={`hist-res ${r.won ? 'ok' : ''}`}><Icon name={r.won ? 'medal' : 'exhaust'} size={24} /><b>{t(r.won ? 'history.won' : r.abandoned ? 'history.abandoned' : 'history.lost')}</b></span><span>{t('history.where', { act: roman(r.act), floor: r.floor })}</span><span>{t('run.difficulty', { n: r.difficulty })}</span><span>{r.players.length > 1 ? r.players.map((p) => p.name).join(', ') : t('history.solo')}</span><time dateTime={r.endedAt}>{new Date(r.endedAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })}</time></button></li>)}</ul>
          {more && runs.length > 0 && <Btn onClick={() => void load(runs.at(-1)?.id)}>{t('history.more')}</Btn>}</>}
      </Sheet>
      {open && <Modal wide title={`${l(TANKS[open.tank].name)}, ${t(open.won ? 'history.won' : open.abandoned ? 'history.abandoned' : 'history.lost')}`} onClose={() => setOpen(null)}><p>{t('history.where', { act: roman(open.act), floor: open.floor })}. {duration(open.durationSec, i18n)}. {encounterName(open.killedBy, l) && t('history.by', { by: encounterName(open.killedBy, l) })}</p><StatTable stats={open.stats} coop={open.players.length > 1} /><CardGrid cards={open.deck.map((c, i) => ({ uid: String(i), ...c }))} /></Modal>}
    </Page>
  );
}
