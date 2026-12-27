import { useEffect, useMemo, useState } from 'react';
import { CARDS, describeRelic, levelProgress, RELICS, TANK_IDS, TANKS, type CardInst, type TankId, type TankXp, STYLES } from '@angle-mort/engine';
import { boxStyle } from '../art/boxes.ts';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic, sfx } from '../audio/audio.ts';
import { errorText, useI18n } from '../i18n/index.ts';
import { api, errorCode } from '../net/api.ts';
import { lockOf, xpOf } from '../progress.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { toast } from '../store/toast.ts';
import { CardGrid } from '../ui/CardGrid.tsx';
import { RelicPic } from '../ui/Item.tsx';
import { Btn, Modal, Sheet } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';
import { RichText } from '../ui/RichText.tsx';
import { Tiers } from '../ui/Tiers.tsx';
import { LevelStrip } from '../ui/Workshop.tsx';

/** Quatre boîtes de maquette ; celle qui est ouverte montre sa notice. */
export function TankPicker({ value, onChange, best, xp, taken }: { value: TankId; onChange: (t: TankId) => void; best?: Record<TankId, number> | undefined; xp?: TankXp | undefined; taken?: Partial<Record<TankId, string>> }) {
  const { t, l, lang } = useI18n();
  const [deck, setDeck] = useState(false);
  const def = TANKS[value], relic = RELICS[def.relic];
  const pool = Object.values(CARDS).filter((c) => c.pool === value && c.rarity !== 'starter');
  const cards = useMemo<CardInst[]>(() => def.deck.map((id, i) => ({ uid: `${i}`, id, up: false })), [def]);
  return (
    <div className="garage">
      <div className="garage-row" role="radiogroup" aria-label={t('garage.pick')}>
        {TANK_IDS.map((id) => {
          const d = TANKS[id], { level, have, need } = levelProgress(xpOf(xp, id)), won = best?.[id] ?? -1;
          return (
            <button type="button" key={id} role="radio" aria-checked={id === value} className={`kitbox ${id === value ? 'on' : ''}`} style={boxStyle(id)} onClick={() => { sfx('drive'); onChange(id); }}>
              <span className="kitbox-art"><TankSprite look={d.look} asset={`tank/${id}`} ground /></span>
              <span className="kitbox-name wide">{l(d.name)}</span><span className="kitbox-role">{l(d.role)}</span>
              <span className="kitbox-xp"><b>{t('xp.level', { n: level })}</b><i style={{ '--v': `${need ? (have / need) * 100 : 100}%` } as React.CSSProperties} /></span>
              {won >= 0 && <span className="kitbox-best"><Icon name="medal" size="1.3em" title={t('tier.bestAria', { n: won })} />{won > 0 && won}</span>}
              {taken?.[id] && <span className="kitbox-taken">{taken[id]}</span>}
            </button>
          );
        })}
      </div>
      <Sheet as="section" className="spec" key={value}>
        <header><h2>{l(def.name)}</h2><ul className="spec-stats"><li><Icon name="heart" size={22} /><b>{def.maxHp}</b> {t('garage.hp')}</li><li><Icon name="armor" size={22} /><b>{def.armor}{'\u00a0'}mm</b> {t('combat.front')}</li><li><Icon name="flank" size={22} /><b>{Math.floor(def.armor / 2)}{'\u00a0'}mm</b> {t('combat.flank')}</li><li><Icon name="energy" size={22} /><b>{def.energy}</b> {t('combat.energy')}</li></ul></header>
        <p className="spec-pitch">{l(def.pitch)}</p>
        <div className="spec-rule"><h3>{t('garage.rule')}</h3><p><RichText text={l(def.signature)} /></p></div>
        <div className="spec-styles"><h3>{t('garage.styles')}</h3><ul>{STYLES[value].map((s) => <li key={s.id}><b>{l(s.name)}</b>{l(s.pitch)}</li>)}</ul></div>
        <div className="spec-kit">{relic && <div className="spec-relic"><RelicPic id={def.relic} /><p><b>{l(relic.name)}</b> <RichText text={describeRelic(def.relic, lang)} /></p></div>}<Btn small icon="cards" onClick={() => setDeck(true)}>{t('garage.deck', { n: def.deck.length })}</Btn></div>
        <LevelStrip tank={value} xp={xp} />
      </Sheet>
      {deck && <Modal wide title={t('garage.deck', { n: def.deck.length })} onClose={() => setDeck(false)}><CardGrid cards={cards} /><p className="note">{t('garage.pool', { n: pool.length, locked: pool.filter((c) => lockOf(c.id, xp)).length })}</p></Modal>}
    </div>
  );
}

export function Play({ first = 'casemate' }: { first?: TankId }) {
  const { t, lang } = useI18n(), { me, refresh } = useSession();
  const [tank, setTank] = useState<TankId>(first), [diff, setDiff] = useState<Partial<Record<TankId, number>>>({}), [busy, setBusy] = useState(false);
  useEffect(() => playMusic('menu'), []);
  const max = me?.unlocked[tank] ?? 0, level = Math.min(diff[tank] ?? max, max); // sans choix, le plus haut palier ouvert
  const start = (): void => {
    setBusy(true);
    api.createLobby({ visibility: 'private', difficulty: level, maxPlayers: 1, tank }).then(({ code }) => { void refresh(); go(`/j/${code}`); }, (e: unknown) => { toast(errorText(lang, errorCode(e)), 'bad'); setBusy(false); });
  };
  return (
    <Page title={t('garage.title')} wide className="page-garage">
      <TankPicker value={tank} onChange={setTank} best={me?.best} xp={me?.xp} />
      <div className="garage-go"><Tiers tank={tank} value={level} open={max} best={me?.best[tank]} onChange={(n) => setDiff({ ...diff, [tank]: n })} />
        {me?.lobby ? <div className="sheet garage-busy"><p>{t('garage.running')}</p><Btn kind="arrow" onClick={() => go(`/j/${me.lobby}`)}>{t('title.resume')}</Btn></div>
          : <div className="garage-start"><Btn kind="arrow" className="big" busy={busy} onClick={start}>{t('garage.go')}</Btn></div>}</div>
    </Page>
  );
}
