import { useEffect, useState } from 'react';
import { POTIONS, TANKS, type RunView } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { sfx } from '../audio/audio.ts';
import { roman, useI18n } from '../i18n/index.ts';
import { act, detach, send } from '../store/game.ts';
import { go } from '../router.ts';
import { SettingsPanel } from '../screens/Settings.tsx';
import { HelpBody } from '../screens/Help.tsx';
import { RunMap } from '../screens/RunMap.tsx';
import { CardGrid } from './CardGrid.tsx';
import { ItemInfo, PotionPic, RelicChip, RelicPic } from './Item.tsx';
import { Btn, HpBar, IconBtn, Modal } from './kit.tsx';
import { notForUs } from './optionKeys.tsx';

type Panel = 'deck' | 'map' | 'menu' | 'settings' | 'help' | 'gear' | 'leave' | null;

/** Bandeau de partie, façon en-tête de notice : PV, ferraille, ravitaillements, artefacts, carte, deck. */
export function RunBar({ view, hp, onPotion, activePotion = null, onLog }: { view: RunView; hp?: number | undefined; onPotion?: ((slot: number) => void) | undefined; activePotion?: number | null; onLog?: () => void }) {
  const { t, l } = useI18n();
  const [panel, setPanel] = useState<Panel>(null);
  const [slot, setSlot] = useState<number | null>(null);
  // D, M, H : ouvre, puis la même touche referme.
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const to = ({ d: 'deck', m: 'map', h: 'help' } as const)[e.key.toLowerCase() as 'd'];
      if (!to || notForUs(e)) return;
      if (panel === to) setPanel(null); else if (!document.querySelector('dialog[open]')) { sfx('click'); setPanel(to); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [panel]);
  const me = view.players.find((p) => p.id === view.you);
  if (!me) return null;
  const tank = TANKS[me.tank], shownHp = hp ?? me.hp, inCombat = view.phase === 'combat';
  const potion = slot === null ? null : me.potions[slot];
  const usable = potion ? (inCombat ? !!onPotion : !!POTIONS[potion]?.anytime && !me.pending) : false;
  const close = (): void => setPanel(null);
  return (
    <header className="runbar">
      <div className="runbar-in">
        <div className="rb-tank" title={l(tank.name)}><TankSprite look={tank.look} asset={`tank/${me.tank}`} /><b className="wide">{l(tank.name)}</b></div>
        <div className="rb-hp"><Icon name="heart" size={24} /><b className="wide">{shownHp}<i>/{me.maxHp}</i></b><HpBar hp={shownHp} max={me.maxHp} label={t('run.hp')} /></div>
        <div className="rb-scrap" title={t('run.scrap')}><Icon name="scrap" size={24} title={t('run.scrap')} /><b>{me.scrap}</b></div>
        <div className="rb-act" title={t('run.difficulty', { n: view.difficulty })}><Icon name="floor" size={24} /><span>{t('run.where', { act: roman(view.act), n: view.floor })}</span></div>
        <ul className="rb-potions" aria-label={t('run.supplies')}>
          {me.potions.map((id, i) => (
            <li key={i}>{id
              ? <button type="button" className={`potion ${activePotion === i ? 'on' : ''}`} aria-label={l(POTIONS[id]?.name)} onClick={() => { sfx('click'); setSlot(i); }}><PotionPic id={id} /></button>
              : <span className="potion potion-empty" aria-label={t('run.emptySlot')} role="img" />}</li>
          ))}
        </ul>
        <nav className="rb-nav" aria-label={t('run.menu')}>
          <IconBtn icon="map" hotkey="M" label={t('run.map')} className="rb-wide" onClick={() => setPanel('map')} />
          <IconBtn icon="cards" label={t('run.deck', { n: me.deck.length })} badge={me.deck.length} hotkey="D" onClick={() => setPanel('deck')} />
          {onLog && <IconBtn icon="log" hotkey="L" label={t('combat.log')} className="rb-wide" onClick={onLog} />}
          <IconBtn icon="gear" label={t('run.menu')} onClick={() => setPanel('menu')} />
        </nav>
      </div>
      <ul className="relics" aria-label={t('run.relics')}>{me.relics.map((r) => <RelicChip key={r.id} {...r} />)}</ul>

      {panel === 'deck' && <Modal wide title={t('run.deck', { n: me.deck.length })} onClose={close}><CardGrid cards={me.deck} /></Modal>}
      {panel === 'map' && <Modal wide className="map-modal" title={t('run.mapTitle', { act: roman(view.act) })} onClose={close}><RunMap view={view} readOnly /></Modal>}
      {panel === 'help' && <Modal wide title={t('help.title')} onClose={close}><HelpBody /></Modal>}
      {panel === 'settings' && <Modal title={t('settings.title')} onClose={close}><SettingsPanel /></Modal>}
      {panel === 'gear' && <Modal title={t('run.relics')} onClose={close}><ul className="gear-list">{me.relics.map((r) => <li key={r.id}><RelicPic id={r.id} /><ItemInfo kind="relic" id={r.id} glossary={false} /></li>)}</ul></Modal>}
      {panel === 'menu' && (
        <Modal title={t('run.menu')} onClose={close}>
          <div className="menu-list">
            <Btn kind="red" onClick={close} icon="next">{t('run.resume')}</Btn>
            <Btn icon="map" onClick={() => setPanel('map')}>{t('run.map')}</Btn>
            <Btn icon="medal" onClick={() => setPanel('gear')}>{t('run.relicsN', { n: me.relics.length })}</Btn>
            {onLog && <Btn icon="log" onClick={() => { close(); onLog(); }}>{t('combat.log')}</Btn>}
            <Btn icon="help" onClick={() => setPanel('help')}>{t('help.title')}</Btn>
            <Btn icon="gear" onClick={() => setPanel('settings')}>{t('settings.title')}</Btn>
            <Btn icon="logout" onClick={() => { detach(); go('/'); }}>{t('run.pause')}</Btn>
            <Btn kind="plain" onClick={() => setPanel('leave')}>{t('run.abandon')}</Btn>
          </div>
        </Modal>
      )}
      {panel === 'leave' && (
        <Modal title={t('run.abandonTitle')} onClose={close}>
          <p>{t(view.players.length > 1 ? 'run.abandonCoop' : 'run.abandonSolo')}</p>
          <div className="row-end"><Btn onClick={close}>{t('run.resume')}</Btn><Btn kind="red" onClick={() => { send({ m: 'lobby', op: 'leave' }); close(); }}>{t('run.abandonYes')}</Btn></div>
        </Modal>
      )}
      {potion && slot !== null && (
        <Modal title={l(POTIONS[potion]?.name)} onClose={() => setSlot(null)}>
          <div className="potion-panel"><div className="potion-big"><PotionPic id={potion} /></div><ItemInfo kind="potion" id={potion} /></div>
          <div className="row-end">
            <Btn onClick={() => { act({ t: 'tossPotion', slot }); setSlot(null); }}>{t('run.toss')}</Btn>
            <Btn kind="red" disabled={!usable} onClick={() => { const s = slot; setSlot(null); if (inCombat) onPotion?.(s); else act({ t: 'potion', slot: s }); }}>{t('run.usePotion')}</Btn>
          </div>
          {!usable && <p className="note">{t(inCombat ? 'run.potionNotNow' : 'run.potionCombatOnly')}</p>}
        </Modal>
      )}
    </header>
  );
}
