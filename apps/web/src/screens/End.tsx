import { useEffect, useState } from 'react';
import { ENCOUNTERS, ENEMIES, TANKS, type RunStats, type RunView } from '@angle-mort/engine';
import type { HistoryRun } from '@angle-mort/server/protocol';
import { Icon } from '../art/icons.tsx';
import { Scene } from '../art/scenes.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic } from '../audio/audio.ts';
import { roman, useI18n, type I18n, type Key } from '../i18n/index.ts';
import { go } from '../router.ts';
import { detach, send, useGame } from '../store/game.ts';
import { useSession } from '../store/session.ts';
import { CardGrid } from '../ui/CardGrid.tsx';
import { RelicChip } from '../ui/Item.tsx';
import { Btn, Modal, Sheet } from '../ui/kit.tsx';

const STATS: [keyof RunStats, Key][] = [['dmgDealt', 'stat.dmgDealt'], ['bestHit', 'stat.bestHit'], ['pierces', 'stat.pierces'], ['ricochets', 'stat.ricochets'], ['torn', 'stat.torn'], ['crossfires', 'stat.crossfires'], ['kills', 'stat.kills'], ['elites', 'stat.elites'], ['bosses', 'stat.bosses'], ['dmgTaken', 'stat.dmgTaken'], ['cardsPlayed', 'stat.cardsPlayed'], ['scrapEarned', 'stat.scrapEarned']];
export function StatTable({ stats, coop }: { stats: RunStats; coop: boolean }) {
  const { t, lang } = useI18n();
  return <dl className="stats">{STATS.filter(([k]) => coop || k !== 'crossfires').map(([k, key]) => <div key={k}><dt>{t(key)}</dt><dd className="wide">{stats[k].toLocaleString(lang)}</dd></div>)}</dl>;
}
export const duration = (sec: number, { t }: I18n): string => (sec >= 3600 ? t('time.hm', { h: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60) }) : t('time.m', { m: Math.max(1, Math.round(sec / 60)) }));
/** Nom des ennemis d'une rencontre, pour dire ce qui a eu raison du tank. */
export const encounterName = (id: string | undefined, l: I18n['l']): string => {
  const e = id ? ENCOUNTERS[id] : undefined;
  return e ? [...new Set(e.enemies)].map((x) => l(ENEMIES[x]?.name)).filter(Boolean).join(', ') : '';
};

export function End({ view, run, unlocked }: { view: RunView | null; run: HistoryRun | null; unlocked?: number | undefined }) {
  const i18n = useI18n(), { t, l } = i18n;
  const lobby = useGame((s) => s.lobby), { refresh } = useSession();
  const [deck, setDeck] = useState(false);
  const me = view?.players.find((p) => p.id === view.you);
  const won = run?.won ?? view?.phase === 'victory', tank = run?.tank ?? me?.tank ?? 'casemate', stats = run?.stats ?? me?.stats;
  const cards = run ? run.deck.map((c, i) => ({ uid: String(i), ...c })) : me?.deck ?? [], relics = run ? run.relics.map((id) => ({ id })) : me?.relics ?? [];
  const coop = (run?.players.length ?? view?.players.length ?? 1) > 1;
  const sceneAct = run?.act ?? view?.act ?? 1, act = roman(sceneAct), floor = run?.floor ?? view?.floor ?? 0, by = encounterName(run?.killedBy, l);
  useEffect(() => { playMusic(won ? 'victory' : 'defeat'); void refresh(); }, [won, refresh]);
  const leave = (to: string): void => { send({ m: 'lobby', op: 'leave' }); setTimeout(() => { detach(); void refresh(); }, 150); go(to); };
  return (
    <div className={`end-screen ${won ? 'won' : 'lost'}`}>
      <Scene act={sceneAct as 1 | 2 | 3} kind="reward" />
      <main className="end-in">
        <Sheet as="section" className="end-card">
          <h1>{t(won ? 'end.won' : run?.abandoned ? 'end.abandoned' : 'end.lost')}</h1>
          <p>{won ? t('end.wonText') : run?.abandoned ? t('end.abandonedText', { act, floor }) : by ? t('end.lostBy', { act, floor, by }) : t('end.lostText', { act, floor })}</p>
          <div className={`end-tank ${won ? '' : 'wrecked'}`}><TankSprite look={TANKS[tank].look} asset={`tank/${tank}`} ground /></div>
          {unlocked !== undefined && <p className="end-unlock"><Icon name="medal" size={26} />{t('end.unlocked', { n: unlocked, tank: l(TANKS[tank].name) })}</p>}
          <div className="end-actions">
            {coop && lobby?.status === 'ended' ? <Btn kind="arrow" onClick={() => send({ m: 'lobby', op: 'again' })}>{t('end.again')}</Btn> : <Btn kind="arrow" onClick={() => leave('/play')}>{t('end.new')}</Btn>}
            <Btn onClick={() => leave('/')}>{t('ui.home')}</Btn>
          </div>
        </Sheet>
        <Sheet as="section" className="end-stats"><h2>{t('end.stats')}{run && <small>{duration(run.durationSec, i18n)}</small>}</h2>{stats && <StatTable stats={stats} coop={coop} />}
          <ul className="relics flat">{relics.map((r) => <RelicChip key={r.id} {...r} />)}</ul>
          <Btn icon="cards" onClick={() => setDeck(true)}>{t('run.deck', { n: cards.length })}</Btn></Sheet>
      </main>
      {deck && <Modal wide title={t('run.deck', { n: cards.length })} onClose={() => setDeck(false)}><CardGrid cards={cards} /></Modal>}
    </div>
  );
}
