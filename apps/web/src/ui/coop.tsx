import { useEffect, useRef, useState } from 'react';
import { SIGNALS, type SignalId } from '@angle-mort/server/protocol';
import { Icon } from '../art/icons.tsx';
import { sfx } from '../audio/audio.ts';
import type { PointOf } from '../combat/usePlayback.ts';
import { SeatMark, type Seat } from '../combat/UnitView.tsx';
import { useI18n } from '../i18n/index.ts';
import { send, useGame } from '../store/game.ts';
import { Btn, IconBtn } from './kit.tsx';

/** Signaux prédéfinis. Ceux qui désignent quelque chose emportent la cible en cours. */
const POINTED = new Set<SignalId>(['focus', 'ricochet-setup', 'crossfire', 'help']);
export function SignalPad({ target }: { target: string | null }) {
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
          {SIGNALS.map((id) => <li key={id}><button type="button" onClick={() => { sfx('signal'); send({ m: 'signal', id, ...(target && POINTED.has(id) && { target }) }); setOpen(false); }}>{t(`signal.${id}`)}</button></li>)}
        </ul>
      )}
    </div>
  );
}

/** Bulles des signaux, au-dessus du tank qui parle, ou en haut de l'écran hors combat. */
export function Bubbles({ seats, pointOf }: { seats: Seat[]; pointOf?: PointOf }) {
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
            <div className="bubble sheet" style={at ? { left: Math.max(8, at.x - 30), top: Math.max(8, at.y - 84) } : undefined}><SeatMark i={seat?.index ?? 0} /><b className="sr">{seat?.name}</b> {t(`signal.${b.id}`)}</div>
            {to && <span className="ping" style={{ left: to.x, top: to.y }}><Icon name="aim" size={64} /></span>}
          </div>
        );
      })}
    </div>
  );
}

/** Alliés absents : après 60 s, vote pour finir leur tour. */
export function AwayBanner() {
  const { t } = useI18n();
  const lobby = useGame((s) => s.lobby), votes = useGame((s) => s.votes), you = useGame((s) => s.view?.you);
  const seenAt = useRef(new Map<string, number>());
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(i); }, []);
  const away = (lobby?.players ?? []).filter((p) => !p.connected && p.id !== you);
  for (const id of [...seenAt.current.keys()]) if (!away.some((p) => p.id === id)) seenAt.current.delete(id);
  const vote = votes.filter((v) => away.some((p) => p.id === v.target));
  if (!away.length) return null;
  return (
    <div className="away-banner sheet" role="status">
      {away.map((p) => {
        // awayMs est daté de la réception : on continue le compte localement.
        if (!seenAt.current.has(p.id)) seenAt.current.set(p.id, Date.now() - p.awayMs);
        const sec = Math.round((Date.now() - (seenAt.current.get(p.id) ?? Date.now())) / 1000), v = vote.find((x) => x.target === p.id), mine = !!you && !!v?.yes.includes(you);
        return (
          <p key={p.id}><Icon name="plug" size={22} /> <span>{t('coop.awayFor', { name: p.name, n: sec })}</span>
            {v ? <Btn small kind={mine ? 'paper' : 'red'} disabled={mine} onClick={() => send({ m: 'voteAway', target: p.id })}>{t(mine ? 'coop.voted' : 'coop.vote', { n: v.yes.length, max: v.needed })}</Btn> : <small>{t('coop.voteSoon')}</small>}
          </p>
        );
      })}
    </div>
  );
}
