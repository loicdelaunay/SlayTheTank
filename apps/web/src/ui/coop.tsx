import { useEffect, useMemo, useRef, useState } from 'react';
import { SIGNALS, type SignalId } from '@angle-mort/server/protocol';
import { Icon } from '../art/icons.tsx';
import { sfx } from '../audio/audio.ts';
import type { PointOf } from '../combat/usePlayback.ts';
import { SeatMark, type Seat } from '../combat/UnitView.tsx';
import { useI18n } from '../i18n/index.ts';
import { send, useGame } from '../store/game.ts';
import { Btn, IconBtn } from './kit.tsx';

/** Signaux prédéfinis. En combat, ceux qui désignent quelque chose passent par `onPoint`. */
const POINTED = new Set<SignalId>(['focus', 'ricochet-setup', 'crossfire', 'help']);
export function SignalPad({ onPoint }: { onPoint?: ((id: SignalId) => void) | undefined }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event): void => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', off);
    return () => removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="signals" ref={box}>
      <IconBtn icon="signal" label={t('coop.signals')} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && (
        <ul className="signal-pad sheet">
          {SIGNALS.map((id) => <li key={id}><button type="button" onClick={() => { setOpen(false); if (onPoint && POINTED.has(id)) { sfx('click'); onPoint(id); } else { sfx('signal'); send({ m: 'signal', id }); } }}>{t(`signal.${id}`)}</button></li>)}
        </ul>
      )}
    </div>
  );
}

/** Le signal choisi attend qu'on touche un tank. « Visez celui-ci » n'a pas de sens sans cible. */
export function PointBar({ id, onSkip, onCancel }: { id: SignalId; onSkip: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="point-bar sheet" role="status"><p>{t('coop.point', { signal: t(`signal.${id}`) })}</p>
      {id !== 'focus' && <Btn small onClick={onSkip}>{t('coop.pointSkip')}</Btn>}<Btn small kind="plain" onClick={onCancel}>{t('ui.cancel')}</Btn></div>
  );
}

/** Bulles des signaux, au-dessus du tank qui parle, ou en haut de l'écran hors combat. */
export function Bubbles({ seats, pointOf, nameOf }: { seats: Seat[]; pointOf?: PointOf; nameOf?: (unit: string) => string }) {
  const { t } = useI18n();
  const bubbles = useGame((s) => s.bubbles);
  const last = useRef(0);
  useEffect(() => { const k = bubbles.at(-1)?.key ?? 0; if (k > last.current) { last.current = k; sfx('signal'); } }, [bubbles]);
  return (
    <div className={`bubbles ${pointOf ? '' : 'bubbles-flat'}`} aria-live="polite">
      {bubbles.map((b) => {
        const seat = seats.find((s) => s.id === b.from), at = pointOf?.(`p:${b.from}`, 'mid'), to = b.target ? pointOf?.(b.target, 'mid') : null;
        return (
          <div key={b.key}>
            <div className="bubble sheet" style={at ? { left: Math.max(8, at.x - 30), top: Math.max(8, at.y - 84) } : undefined}><SeatMark i={seat?.index ?? 0} /><b className="sr">{seat?.name}</b> {t(`signal.${b.id}`)}{b.target && nameOf?.(b.target) ? <b>{nameOf(b.target)}</b> : null}</div>
            {to && <span className="ping" style={{ left: to.x, top: to.y }}><Icon name="aim" size={64} /></span>}
          </div>
        );
      })}
    </div>
  );
}

interface Away { id: string; name: string; sec: number; vote: { yes: number; needed: number; mine: boolean } | null }
/** Alliés absents, avec le compte des secondes et le vote ouvert contre eux. */
function useAway(): Away[] {
  const lobby = useGame((s) => s.lobby), votes = useGame((s) => s.votes), you = useGame((s) => s.view?.you);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, []);
  // awayMs est daté de la réception : on continue le compte localement.
  const since = useMemo(() => new Map((lobby?.players ?? []).map((p) => [p.id, Date.now() - p.awayMs])), [lobby]);
  return (lobby?.players ?? []).filter((p) => !p.connected && p.id !== you).map((p) => {
    const v = votes.find((x) => x.target === p.id);
    return { id: p.id, name: p.name, sec: Math.round((Date.now() - since.get(p.id)!) / 1000), vote: v ? { yes: v.yes.length, needed: v.needed, mine: !!you && v.yes.includes(you) } : null };
  });
}
const voteAway = (target: string): void => { send({ m: 'voteAway', target }); };

/** Bandeau des absents : après 60 s, vote pour finir leur tour. */
export function AwayBanner() {
  const { t } = useI18n(), away = useAway();
  if (!away.length) return null;
  return (
    <div className="away-banner sheet" role="status">
      {away.map(({ id, name, sec, vote }) => (
        <p key={id}><Icon name="plug" size={22} /> <span>{t('coop.awayFor', { name, n: sec })}</span>
          {vote ? <Btn small kind={vote.mine ? 'paper' : 'red'} disabled={vote.mine} onClick={() => voteAway(id)}>{t(vote.mine ? 'coop.voted' : 'coop.vote', { n: vote.yes, max: vote.needed })}</Btn> : <small>{t('coop.voteSoon')}</small>}
        </p>
      ))}
    </div>
  );
}
/** Même information dans la fiche de l'allié, là où un bandeau cacherait le terrain. */
export function AwayInCard({ id }: { id: string }) {
  const { t } = useI18n(), a = useAway().find((x) => x.id === id);
  if (!a) return null;
  if (!a.vote) return <span className="away-act">{t('coop.awayShort', { n: a.sec })}</span>;
  return <button type="button" className="away-act away-vote" disabled={a.vote.mine} aria-label={`${t('coop.awayFor', { name: a.name, n: a.sec })} ${t('coop.vote', { n: a.vote.yes, max: a.vote.needed })}`} onClick={() => { sfx('click'); voteAway(id); }}>{t(a.vote.mine ? 'coop.votedShort' : 'coop.voteShort', { n: a.vote.yes, max: a.vote.needed })}</button>;
}
