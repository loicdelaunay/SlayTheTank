import { useEffect, useMemo, useState } from 'react';
import { CARDS, describeRelic, MAX_DIFFICULTY, RELICS, TANKS, type CardInst, type TankId } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic, sfx } from '../audio/audio.ts';
import { errorText, isKey, useI18n } from '../i18n/index.ts';
import { api, errorCode } from '../net/api.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { toast } from '../store/toast.ts';
import { CardGrid } from '../ui/CardGrid.tsx';
import { RelicPic } from '../ui/Item.tsx';
import { Btn, Modal, Sheet } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';
import { RichText } from '../ui/RichText.tsx';

export const TANK_IDS = ['casemate', 'billard', 'rempart', 'demonteur'] as const satisfies readonly TankId[];
const BOX: Record<TankId, string> = { casemate: '#b3281a', billard: '#1f6b52', rempart: '#2c5f7d', demonteur: '#b06a14' };

/** Quatre boîtes de maquette ; celle qui est ouverte montre sa notice. */
export function TankPicker({ value, onChange, unlocked, taken }: { value: TankId; onChange: (t: TankId) => void; unlocked?: Record<TankId, number>; taken?: Partial<Record<TankId, string>> }) {
  const { t, l, lang } = useI18n();
  const [deck, setDeck] = useState(false);
  const def = TANKS[value], relic = RELICS[def.relic];
  const cards = useMemo<CardInst[]>(() => def.deck.map((id, i) => ({ uid: `${i}`, id, up: false })), [def]);
  return (
    <div className="garage">
      <div className="garage-row" role="radiogroup" aria-label={t('garage.pick')}>
        {TANK_IDS.map((id) => {
          const d = TANKS[id];
          return (
            <button type="button" key={id} role="radio" aria-checked={id === value} className={`kitbox ${id === value ? 'on' : ''}`} style={{ '--box': BOX[id] } as React.CSSProperties} onClick={() => { sfx('drive'); onChange(id); }}>
              <span className="kitbox-art"><TankSprite look={d.look} asset={`tank/${id}`} ground /></span>
              <span className="kitbox-name wide">{l(d.name)}</span><span className="kitbox-role">{l(d.role)}</span>
              {unlocked && unlocked[id] > 0 && <span className="kitbox-best"><Icon name="medal" size="1.3em" />{unlocked[id]}</span>}
              {taken?.[id] && <span className="kitbox-taken">{taken[id]}</span>}
            </button>
          );
        })}
      </div>
      <Sheet as="section" className="spec" key={value}>
        <header><h2>{l(def.name)}</h2><ul className="spec-stats"><li><Icon name="heart" size={22} /><b>{def.maxHp}</b> {t('garage.hp')}</li><li><Icon name="armor" size={22} /><b>{def.armor}</b> {t('combat.front')}</li><li><Icon name="flank" size={22} /><b>{Math.floor(def.armor / 2)}</b> {t('combat.flank')}</li><li><Icon name="energy" size={22} /><b>{def.energy}</b> {t('combat.energy')}</li></ul></header>
        <p className="spec-pitch">{l(def.pitch)}</p>
        <div className="spec-rule"><h3>{t('garage.rule')}</h3><p><RichText text={l(def.signature)} /></p></div>
        <div className="spec-kit">{relic && <div className="spec-relic"><RelicPic id={def.relic} /><p><b>{l(relic.name)}</b> <RichText text={describeRelic(def.relic, lang)} /></p></div>}<Btn small icon="cards" onClick={() => setDeck(true)}>{t('garage.deck', { n: def.deck.length })}</Btn></div>
      </Sheet>
      {deck && <Modal wide title={t('garage.deck', { n: def.deck.length })} onClose={() => setDeck(false)}><CardGrid cards={cards} /><p className="note">{t('garage.pool', { n: Object.values(CARDS).filter((c) => c.pool === value).length })}</p></Modal>}
    </div>
  );
}

export function DifficultyPicker({ value, max, onChange, disabled }: { value: number; max: number; onChange: (n: number) => void; disabled?: boolean }) {
  const { t } = useI18n();
  const key = (n: number): string => { const k = `diff.${n}`; return isKey(k) ? t(k) : ''; };
  return (
    <div className="diff sheet">
      <div className="diff-head"><h3>{t('garage.difficulty')}</h3><div className="stepper"><button type="button" aria-label={t('garage.easier')} disabled={disabled || value <= 0} onClick={() => { sfx('click'); onChange(value - 1); }}>−</button><output className="wide">{value}</output><button type="button" aria-label={t('garage.harder')} disabled={disabled || value >= max} onClick={() => { sfx('click'); onChange(value + 1); }}>+</button></div></div>
      <div className="diff-track" aria-hidden="true">{Array.from({ length: MAX_DIFFICULTY + 1 }, (_, i) => <i key={i} className={i <= value ? 'on' : i > max ? 'lock' : ''} />)}</div>
      {value === 0 ? <p>{t('diff.0')}</p> : <ul>{Array.from({ length: value }, (_, i) => <li key={i}>{key(value - i)}</li>)}</ul>}
      {max < MAX_DIFFICULTY && <p className="note"><Icon name="lock" size="1.1em" /> {t('garage.locked', { n: max + 1 })}</p>}
    </div>
  );
}

export function Play() {
  const { t, lang } = useI18n(), { me, refresh } = useSession();
  const [tank, setTank] = useState<TankId>('casemate'), [diff, setDiff] = useState(0), [busy, setBusy] = useState(false);
  useEffect(() => playMusic('menu'), []);
  const max = me?.unlocked[tank] ?? 0, level = Math.min(diff, max);
  const start = (): void => {
    setBusy(true);
    api.createLobby({ visibility: 'private', difficulty: level, maxPlayers: 1, tank }).then(({ code }) => { void refresh(); go(`/j/${code}`); }, (e: unknown) => { toast(errorText(lang, errorCode(e)), 'bad'); setBusy(false); });
  };
  return (
    <Page title={t('garage.title')} wide className="page-garage">
      <TankPicker value={tank} onChange={setTank} unlocked={me?.unlocked ?? { casemate: 0, billard: 0, rempart: 0, demonteur: 0 }} />
      <div className="garage-go"><DifficultyPicker value={level} max={max} onChange={setDiff} />
        {me?.lobby ? <div className="sheet garage-busy"><p>{t('garage.running')}</p><Btn kind="arrow" onClick={() => go(`/j/${me.lobby}`)}>{t('title.resume')}</Btn></div>
          : <Btn kind="arrow" className="big" busy={busy} onClick={start}>{t('garage.go')}</Btn>}</div>
    </Page>
  );
}
