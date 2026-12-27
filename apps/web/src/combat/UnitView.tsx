import { memo, type CSSProperties, type ReactNode, type Ref } from 'react';
import { describeMove, describeStatus, ENEMIES, KEYWORDS, STATUSES, TANKS, type EnemyDef, type HpForecast, type IntentPreview, type StatusId, type TankDef, type TankId } from '@angle-mort/engine';
import { Icon, StatusIcon, type IconName } from '../art/icons.tsx';
import { assetImage } from '../art/manifest.ts';
import { MineArt, TurretArt } from '../art/turrets.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { useI18n } from '../i18n/index.ts';
import { TEXT_SCALE, useSettings } from '../store/settings.ts';
import { HpBar } from '../ui/kit.tsx';
import { RichText } from '../ui/RichText.tsx';
import { Tip, TipGroup } from '../ui/tip.tsx';
import { plateAt, type Slot } from './layout.ts';
import type { UnitDisp } from './playback.ts';

/** Repère d'un joueur : couleur ET numéro. */
export const SEAT_COLORS = ['#ffc91f', '#5aa0d6', '#d43f12', '#6fae4c'] as const;
export const SeatMark = ({ i }: { i: number }) => <span className="seat" style={{ background: SEAT_COLORS[i % 4] }} aria-hidden="true">{i + 1}</span>;

export const flankOf = (armor: number, faceStance: boolean): number => (faceStance ? 0 : Math.floor(armor / 2));

export function ArmorPair({ front, flank, base }: { front: number; flank: number; base?: number }) {
  const { t } = useI18n();
  return (
    <Tip className="armor-pair" label={t('combat.armorAria', { front, flank })} body={<div className="item-info"><strong>{t('combat.front')} {front}{'\u00a0'}mm, {t('combat.flank')} {flank}{'\u00a0'}mm</strong><p>{t('combat.armorTip')}</p>{base !== undefined && base !== front && <p>{t('combat.armorWas', { n: base })}</p>}</div>}>
      <span className={base !== undefined && front < base ? 'worn' : base !== undefined && front > base ? 'raised' : ''}><Icon name="armor" size="1.15em" />{front}</span>
      <span className="flank"><Icon name="flank" size=".95em" />{flank}<i className="mm">mm</i></span>
    </Tip>
  );
}

/** `room` : largeur disponible ; ce qui dépasse est regroupé dans un « +n ». */
export function Statuses({ statuses, compact, room }: { statuses: UnitDisp['statuses']; compact: boolean; room: number }) {
  const { lang, l } = useI18n();
  const scale = useSettings((s) => TEXT_SCALE[s.textSize]), fits = Math.max(2, Math.floor(room / ((compact ? 34 : 44) * scale)));
  const list = (Object.entries(statuses) as [StatusId, number][]).filter(([, n]) => n > 0);
  if (!list.length) return null;
  const shown = list.length > fits ? list.slice(0, fits - 1) : list, rest = list.slice(shown.length);
  const info = ([id, n]: [StatusId, number]): ReactNode => <div key={id} className="item-info"><strong>{l(STATUSES[id].name)} {n}</strong><p>{describeStatus(id, n, lang)}</p></div>;
  return (
    <ul className="statuses">
      {shown.map(([id, n]) => <Tip as="li" key={id} className={`status status-${STATUSES[id].kind}`} label={`${l(STATUSES[id].name)} ${n}`} body={() => info([id, n])}><StatusIcon id={id} size="1.45em" /><b>{n}</b></Tip>)}
      {rest.length > 0 && <Tip as="li" className="status status-more" label={`+${rest.length}`} body={() => rest.map(info)}>+{rest.length}</Tip>}
    </ul>
  );
}

const INTENT_ICON: Record<IntentPreview['kind'], IconName> = { attack: 'pen', attackDebuff: 'pen', attackDefend: 'pen', defend: 'plating', buff: 'buff', debuff: 'debuff', summon: 'summon', escape: 'escape', stunned: 'stunned', unknown: 'help' };

export interface Seat { id: string; name: string; index: number }

/** Intention annoncée : flèche rouge pour un tir, avec dégâts, PEN et chance de te percer. */
export function Intent({ intent, moveId, def, you, seats, compact }: { intent: IntentPreview; moveId: string; def: EnemyDef; you: string; seats: Seat[]; compact: boolean }) {
  const { lang, l, t } = useI18n();
  const move = def.moves.find((m) => m.id === moveId);
  const { shots } = intent, mine = intent.targets.includes(you), coop = seats.length > 1;
  const chance = shots ? shots.chance[you] ?? Object.values(shots.chance)[0] : undefined;
  const aimed = seats.filter((s) => intent.targets.includes(s.id));
  const direct = intent.direct?.[you] ?? Object.values(intent.direct ?? {})[0];
  const body = (): ReactNode => (
    <div className="item-info">
      <strong>{move ? l(move.name) : t('intent.unknown')}</strong><small>{t(`intent.${intent.kind}`)}</small>
      {move && <p><RichText text={describeMove(move, lang, intent.numbers)} /></p>}
      {shots?.first && <p>{shots.first.player === you ? t('intent.firstYou', { pen: shots.first.pen, n: shots.first.chance }) : t('intent.firstOn', { name: seats.find((s) => s.id === shots.first?.player)?.name ?? '', pen: shots.first.pen, n: shots.first.chance })}</p>}
      {shots && aimed.filter((s) => shots.chance[s.id] !== undefined).map((s) => <p key={s.id}>{coop && <SeatMark i={s.index} />} {s.id === you ? t('intent.chanceYou', { n: shots.chance[s.id] ?? 0 }) : t('intent.chanceOn', { name: s.name, n: shots.chance[s.id] ?? 0 })}</p>)}
      {!shots && coop && aimed.length > 0 && <p>{t('intent.targets', { names: aimed.map((s) => s.name).join(', ') })}</p>}
    </div>
  );
  const text = shots ? t('intent.aria', { dmg: shots.dmg, hits: shots.hits, pen: shots.pen, chance: chance ?? 0 }) : t(`intent.${intent.kind}`);
  return (
    <Tip as="div" className={`intent intent-${shots ? 'shot' : intent.kind} ${coop && !mine && shots ? 'elsewhere' : ''}`} label={text} body={body}>
      {shots ? <>
        <b className="intent-dmg">{shots.dmg}{shots.hits > 1 && <i>×{shots.hits}</i>}</b>
        <span className="intent-pen"><Icon name="pen" size="1em" />{shots.pen}{!compact && <i className="mm">mm</i>}</span>
        {chance !== undefined && <span className="intent-pct">{chance}{compact ? '%' : ' %'}</span>}
        {!!direct && <span className="intent-pen">+<Icon name="dmg" size="1em" />{direct}</span>}
        {intent.plating ? <Icon name="plating" size="1.1em" /> : intent.kind === 'attackDebuff' ? <Icon name="debuff" size="1em" /> : null}
      </> : <><Icon name={INTENT_ICON[intent.kind]} size="1.3em" />{!!intent.plating && <b>{intent.plating}</b>}{!compact && <span className="intent-name">{t(`intent.short.${intent.kind}`)}</span>}</>}
      {coop && !compact && aimed.length > 0 && <span className="intent-seats">{aimed.map((s) => <SeatMark key={s.id} i={s.index} />)}</span>}
    </Tip>
  );
}

/** « Il lui restera 12 PV », et le sort de l'obus s'il ne perce pas. */
function Forecast({ f, hp, compact }: { f: HpForecast; hp: number; compact: boolean }) {
  const { t } = useI18n(), hit = f.pierce < hp, kill = f.pierce === 0, other = f.miss;
  return (
    <div className="fore" role="status">
      {hit && <span className={kill ? 'fore-kill' : 'fore-hit'}><Icon name={kill ? 'exhaust' : 'heart'} size="1.05em" />{kill ? t('fore.kill') : compact ? f.pierce : t('fore.left', { n: f.pierce })}</span>}
      {other !== undefined && (hit || other < hp) && <span className="fore-miss"><Icon name="bounce" size="1em" />{compact ? (other === 0 ? '0' : other) : t(hit ? 'fore.miss' : 'fore.onlyMiss', { n: other })}</span>}
    </div>
  );
}
/** Tourelles du joueur, posées derrière son tank. */
export function Turrets({ list }: { list: NonNullable<UnitDisp['turrets']> }) {
  const { l, t } = useI18n();
  return (
    <TipGroup className="turrets">
      {list.map((x) => { const k = KEYWORDS[`t-${x.kind}`]; return <Tip key={x.uid} className="turret" data-turret={x.uid} label={`${l(k?.name)}, ${t('turret.level', { n: x.level })}`} body={<div className="item-info"><strong>{l(k?.name)}</strong><small>{t('turret.level', { n: x.level })}</small><p>{l(k?.text)}</p></div>}><TurretArt kind={x.kind} /><b>{x.level}</b></Tip>; })}
    </TipGroup>
  );
}

interface Props {
  id: string; side: 'player' | 'enemy'; def: string; name: string; slot: Slot; disp: UnitDisp; baseArmor: number;
  /** Particularités d'un ennemi, chiffres du moment compris. */
  traits?: string;
  faceStance?: boolean; intent?: ReactNode; targetable?: boolean; hovered?: boolean; /** C'est à lui d'agir, pendant le tour ennemi. */ acting?: boolean; tag?: ReactNode; under?: ReactNode;
  /** Largeur libre pour les altérations du joueur, à côté de ses autres repères. */
  footRoom?: number | undefined;
  spriteRef: Ref<HTMLButtonElement>; targetLabel?: string; seat?: number | undefined;
  /** Joueurs visés, dans la plaque quand l'intention n'a pas la place de les montrer. */
  aimed?: Seat[] | undefined;
  /** Ce qu'il lui restera après le tir en préparation. */
  forecast?: HpForecast | undefined;
  onHover?: (on: boolean, touch: boolean) => void; onPick?: (touch: boolean) => void;
}
/** Dégâts visibles sur la caisse, d'après les PV restants. */
export const wearOf = (hp: number, max: number): number => { const k = hp / Math.max(1, max); return k > 0.75 ? 0 : k > 0.5 ? 1 : k > 0.25 ? 2 : 3; };
/** Chacun son rythme : les moteurs ne tournent pas à l'unisson. */
const beatOf = (id: string): string => `-${((Number(id.replace(/\D/g, '')) || 0) * 0.83 + (id.startsWith('e') ? 0.4 : 0)) % 2.9}s`;

export const UnitView = memo(function UnitView(p: Props) {
  const { l, t } = useI18n();
  const def: EnemyDef | TankDef | undefined = p.side === 'enemy' ? ENEMIES[p.def] : TANKS[p.def as TankId];
  if (!def) return null;
  const { slot, disp, traits } = p, wear = wearOf(disp.hp, disp.maxHp);
  const fore = disp.alive ? p.forecast : undefined, after = fore?.pierce, mines = p.side === 'enemy' ? Math.min(5, disp.statuses.mine ?? 0) : 0;
  const asset = `${p.side === 'enemy' ? 'enemy' : 'tank'}/${p.def}`;
  const img = assetImage(asset);
  const style = { left: slot.x, top: slot.y, width: slot.w, height: slot.h, zIndex: slot.z, '--room': `${Math.round(slot.room)}px`, '--beat': beatOf(p.id), ...(img && { '--plate-at': `${(plateAt(slot, img, p.side === 'enemy') * 100).toFixed(1)}%` }) } as CSSProperties;
  return (
    <div className={`unit unit-${p.side} ${img ? 'photo' : ''} ${slot.compact ? 'compact' : ''} ${disp.alive ? '' : 'dead'} ${p.targetable ? 'targetable' : ''} ${p.hovered ? 'hovered' : ''} ${p.acting ? 'acting' : ''}`} style={style} data-unit={p.id} data-anchor={p.id}>
      <button type="button" ref={p.spriteRef} className="unit-hit" tabIndex={p.targetable ? 0 : -1} aria-label={p.targetable ? (p.targetLabel ?? p.name) : p.name}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') p.onHover?.(true, false); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') p.onHover?.(false, false); }}
        onFocus={() => p.targetable && p.onHover?.(true, false)} onClick={(e) => p.onPick?.((e.nativeEvent as PointerEvent).pointerType === 'touch')}>
        <TankSprite look={def.look} asset={asset} flip={p.side === 'enemy'} ground wear={wear} />
        {mines > 0 && disp.alive && <span className="mines" aria-hidden="true">{Array.from({ length: mines }, (_, i) => <MineArt key={i} />)}</span>}
        <span className={`fumes fumes-${wear}`} aria-hidden="true"><i /><i /><i /></span>
      </button>
      {!!disp.turrets?.length && <Turrets list={disp.turrets} />}
      <TipGroup className="unit-top" onTap={p.targetable && p.onPick ? () => p.onPick?.(true) : undefined}>
        {disp.alive && p.intent}
        <div className="plate sheet">
          <div className="plate-row plate-head">
            {p.seat !== undefined && <SeatMark i={p.seat} />}{traits ? <Tip className={`plate-name traits ${p.name.length > 13 ? 'long' : ''}`} label={`${p.name}. ${traits}`} body={<div className="item-info"><strong>{p.name}</strong><p><RichText text={traits} /></p></div>}>{p.name}</Tip> : <span className={`plate-name ${p.name.length > 13 ? 'long' : ''}`}>{p.name}</span>}
            <ArmorPair front={disp.armor} flank={flankOf(disp.armor, !!p.faceStance)} base={p.baseArmor} />
            {!!p.aimed?.length && <span className="aimed-at" title={t('intent.targets', { names: p.aimed.map((s) => s.name).join(', ') })}>{p.aimed.map((s) => <SeatMark key={s.id} i={s.index} />)}</span>}
          </div>
          <div className="plate-row plate-hpline">
            {disp.plating > 0 && <span className="plate-plating" title={t('combat.plating', { n: disp.plating })}><Icon name="plating" size="1.25em" title={t('combat.platingWord')} />{disp.plating}</span>}
            <HpBar hp={disp.hp} max={disp.maxHp} plating={disp.plating} label={t('combat.hpOf', { name: p.name })} after={after} />
            <span className="plate-hp">{disp.hp}{slot.compact ? '' : `/${disp.maxHp}`}</span>
          </div>
          {fore && <Forecast f={fore} hp={disp.hp} compact={slot.compact} />}
        </div>
        {p.tag}
      </TipGroup>
      <TipGroup className="unit-foot"><Statuses statuses={disp.statuses} compact={slot.compact} room={p.side === 'enemy' ? slot.room : p.footRoom ?? Infinity} />{p.under}</TipGroup>
      <span className="sr">{l(def.name)}</span>
    </div>
  );
});
