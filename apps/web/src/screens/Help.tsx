import type { ReactNode } from 'react';
import { AMMO_TEXTS, KEYWORDS, MAX_DIFFICULTY, MAX_TANK_LEVEL, STATUSES, TANKS, XP, type StatusId, type TankLook } from '@angle-mort/engine';
import { Icon, StatusIcon } from '../art/icons.tsx';
import { explosion } from '../art/svg.ts';
import { TankSprite } from '../art/TankSprite.tsx';
import { useI18n } from '../i18n/index.ts';
import { Sheet, Step } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';

const FORT: TankLook = { size: 'l', hull: 'bunker', turret: 'dome', gun: 'short', paint: '#5f7687', accent: '#9fb2bf', camo: 'stripes', extras: ['antenna'] };
const FLY: TankLook = { size: 's', hull: 'light', turret: 'wide', gun: 'autocannon', paint: '#b8543a', accent: '#f0c38a', extras: ['lights'] };

function Shot({ d, dashed }: { d: string; dashed?: boolean }) {
  return <><path d={d} fill="none" stroke="#fff" strokeWidth="7" /><path d={d} fill="none" stroke="#d9361e" strokeWidth="4" strokeDasharray={dashed ? '9 5' : undefined} markerEnd="url(#h-tip)" /></>;
}
/** Vignette : tanks posés sur un cadre 600 × 200, avec un tracé par-dessus. */
function Plate({ tanks, children, label }: { tanks: { look: TankLook; asset: string; x: number; w: number; flip?: boolean; armor?: string }[]; children: ReactNode; label: string }) {
  return (
    <figure className="help-plate" role="img" aria-label={label}>
      {tanks.map((k, i) => <span key={i} className="help-tank" style={{ left: `${k.x / 6}%`, width: `${k.w / 6}%` }}><TankSprite look={k.look} asset={k.asset} flip={k.flip} ground />{k.armor && <b className="help-armor sheet"><Icon name="armor" size="1.2em" />{k.armor}</b>}</span>)}
      <svg viewBox="0 0 600 200" aria-hidden="true"><defs><marker id="h-tip" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="#d9361e" stroke="#fff" /></marker></defs>{children}</svg>
    </figure>
  );
}
const Boom = ({ x, y, r = 16 }: { x: number; y: number; r?: number }) => <g dangerouslySetInnerHTML={{ __html: explosion(x, y, r, 7) }} />;
const Tag = ({ x, y, children, blue }: { x: number; y: number; children: string; blue?: boolean }) => <g transform={`translate(${x} ${y})`}><rect x="-64" y="-15" width="128" height="28" fill="#f6f5f0" stroke="#1c1b1a" strokeWidth="1.500" /><text textAnchor="middle" y="5" className="help-tag" fill={blue ? '#2b5c86' : '#d9361e'}>{children}</text></g>;

export function HelpBody() {
  const { t, l } = useI18n();
  const me = { look: TANKS.casemate.look, asset: 'tank/casemate' }, fort = { look: FORT, asset: 'enemy/forteresse', flip: true }, fly = { look: FLY, asset: 'enemy/moustique', flip: true };
  return (
    <div className="help">
      <section><Step n={1}>{t('help.goalT')}</Step><p>{t('help.goal')}</p></section>
      <section><Step n={2}>{t('help.pierceT')}</Step>
        <Plate label={t('help.pierce')} tanks={[{ ...me, x: 10, w: 230 }, { ...fort, x: 390, w: 200, armor: '80' }]}><Shot d="M228 108L424 116" dashed /><Boom x={428} y={116} /><Tag x={320} y={70}>{t('fx.pierce')}</Tag></Plate>
        <p>{t('help.pierce')}</p>
        <table className="help-odds"><caption>{t('help.odds')}</caption><tbody><tr><th scope="row">{t('help.gap')}</th>{['−50 mm', '−30 mm', '−10 mm', t('help.enough')].map((x) => <td key={x}>{x}</td>)}</tr><tr><th scope="row">{t('help.chance')}</th>{[0, 40, 80, 100].map((x) => <td key={x}><b>{x} %</b></td>)}</tr></tbody></table></section>
      <section><Step n={3}>{t('help.ricochetT')}</Step>
        <Plate label={t('help.ricochet')} tanks={[{ ...me, x: 0, w: 210 }, { ...fly, x: 250, w: 140, armor: '60' }, { ...fort, x: 410, w: 185, armor: '160' }]}><Shot d="M200 102L440 112" dashed /><Boom x={444} y={112} r={13} /><Shot d="M440 110L334 140" dashed /><Boom x={330} y={142} /><Tag x={420} y={56} blue>{t('fx.ricochet')}</Tag></Plate>
        <p>{t('help.ricochet')}</p></section>
      <section><Step n={4}>{t('help.flankT')}</Step><p>{t('help.flank')}</p><ul className="help-pair"><li><Icon name="armor" size={40} /><b>{t('combat.front')}</b> {t('help.frontIs')}</li><li><Icon name="flank" size={40} /><b>{t('combat.flank')}</b> {t('help.flankIs')}</li></ul></section>
      <section><Step n={5}>{t('help.wearT')}</Step><p>{t('help.wear')}</p><ol className="help-wear" aria-hidden="true">{[150, 130, 110, 90].map((n, i) => <li key={n}><Icon name="armor" size={34} /><b>{n}</b><span>{[0, 40, 80, 100][i]} %</span></li>)}</ol></section>
      <section><Step n={6}>{t('help.ammoT')}</Step><p>{t('help.ammo')}</p><dl className="help-status">{(['ap', 'apcr', 'heat', 'he', 'fire', 'mg'] as const).map((a) => <div key={a}><dt>{l(AMMO_TEXTS[a].name)}</dt><dd>{l(AMMO_TEXTS[a].text)}</dd></div>)}</dl></section>
      <section><Step n={7}>{t('help.breachT')}</Step><p>{t('help.breach')}</p></section>
      <section><Step n={8}>{t('help.platingT')}</Step><p>{t('help.plating')}</p></section>
      <section><Step n={9}>{t('help.crossT')}</Step>
        <Plate label={t('help.cross')} tanks={[{ look: TANKS.billard.look, asset: 'tank/billard', x: 0, w: 150 }, { ...me, x: 130, w: 200 }, { ...fort, x: 400, w: 195 }]}><Shot d="M138 76C240 30 340 50 436 92" dashed /><Shot d="M322 108L446 134" dashed /><Boom x={450} y={136} r={20} /><Tag x={360} y={166}>{t('combat.flank')}</Tag></Plate>
        <p>{t('help.cross')}</p></section>
      <section><Step n={10}>{t('help.growT')}</Step><p>{t('help.grow', { floor: XP.floor, elite: XP.elite, boss: XP.boss, win: XP.win, max: MAX_TANK_LEVEL })}</p><p>{t('help.tiers', { max: MAX_DIFFICULTY, pct: XP.perDifficultyPct })}</p></section>
      <section><Step n={11}>{t('help.controlsT')}</Step><dl className="help-keys"><div><dt>{t('help.mouse')}</dt><dd>{t('help.mouseText')}</dd></div><div><dt>{t('help.touch')}</dt><dd>{t('help.touchText')}</dd></div><div><dt>{t('help.keys')}</dt><dd><ul className="key-list">{KEYS(t).map(([keys, what]) => <li key={what}><span>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>{what}</li>)}</ul></dd></div></dl></section>
      <section><h3>{t('help.statuses')}</h3><dl className="help-status">{(Object.keys(STATUSES) as StatusId[]).map((id) => <div key={id}><dt><StatusIcon id={id} size={28} />{l(STATUSES[id].name)}</dt><dd>{l(STATUSES[id].rule)}</dd></div>)}</dl></section>
      <section><h3>{t('help.words')}</h3><dl className="help-status">{Object.entries(KEYWORDS).filter(([id]) => !(id in STATUSES) && !id.startsWith('a-')).map(([id, k]) => <div key={id}><dt>{l(k.name)}</dt><dd>{l(k.text)}</dd></div>)}</dl></section>
    </div>
  );
}
const KEYS = (t: ReturnType<typeof useI18n>['t']): [string[], string][] => [
  [['1', '…', '0'], t('help.k1')], [['←', '→'], t('help.kArrows')], [['Tab', '↑', '↓'], t('help.k2')], [[t('help.enter')], t('help.k3')], [['E'], t('help.k4')], [[t('help.esc')], t('help.k5')],
  [['P'], t('help.kP')], [['F'], t('help.kF')], [['A', 'S', 'X'], t('help.kPiles')], [['D'], t('help.kDeck')], [['M'], t('help.kMap')], [['L'], t('help.kLog')], [['H'], t('help.kHelp')], [[t('help.space')], t('help.kSpace')],
];
export function HelpPage() {
  const { t } = useI18n();
  return <Page title={t('help.title')} wide><Sheet className="help-page"><HelpBody /></Sheet></Page>;
}
