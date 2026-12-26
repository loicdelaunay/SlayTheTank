/** Paliers de difficulté, de 0 à 10 : on les gagne un par un. */
import { useEffect, useState } from 'react';
import { MAX_DIFFICULTY, TANKS, XP, type TankId } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { sfx } from '../audio/audio.ts';
import { isKey, useI18n } from '../i18n/index.ts';
import { tierWon } from '../progress.ts';
import { useMedia } from './useMedia.ts';

const TIERS = Array.from({ length: MAX_DIFFICULTY + 1 }, (_, i) => i);
export function useTierText(): (n: number) => string {
  const { t } = useI18n();
  return (n) => { const k = `diff.${n}`; return isKey(k) ? t(k) : ''; };
}
/** Médaille de palier, avec son numéro au centre. */
export const TierMedal = ({ n }: { n: number }) => (
  <svg className="tier-medal" viewBox="0 0 100 130" aria-hidden="true">
    <path d="M24 2H50L58 58H40Z" fill="#1f6b52" stroke="#0b2c38" strokeWidth="2.500" /><path d="M76 2H50L42 58H60Z" fill="#0b7285" stroke="#0b2c38" strokeWidth="2.500" /><path d="M31 3H38L49 57H44ZM69 3H62L51 57H56Z" fill="#f3f8f5" />
    {Array.from({ length: 18 }, (_, i) => <circle key={i} cx={50 + 36 * Math.cos((i * Math.PI) / 9)} cy={88 + 36 * Math.sin((i * Math.PI) / 9)} r="5.500" fill="#c98500" />)}
    <circle cx="50" cy="88" r="36.500" fill="#ffc91f" /><path d="M22 74a31 31 0 0 1 50 -14" stroke="#ffe7a6" strokeWidth="4" fill="none" strokeLinecap="round" /><circle cx="50" cy="88" r="26" fill="#ffda5c" stroke="#8a5a06" strokeWidth="1.500" />
    <text x="50" y="100" textAnchor="middle">{n}</text>
  </svg>
);

/** `open`, `best` : plus hauts paliers ouvert au joueur et gagné par lui avec ce tank. `guest` : l'hôte choisit, le joueur consulte. */
export function Tiers({ tank, value, open, best = -1, onChange, guest }: { tank: TankId; value: number; open: number; best?: number | undefined; onChange: (n: number) => void; guest?: boolean }) {
  const { t, l } = useI18n(), text = useTierText(), roomy = useMedia('(min-width: 701px) and (min-height: 980px)');
  // Un invité joue au palier de l'hôte, même s'il ne l'a pas encore ouvert lui-même.
  const reach = guest ? Math.max(open, value) : open;
  /** Palier verrouillé qu'on regarde sans pouvoir le choisir. */
  const [peek, setPeek] = useState<number | null>(null);
  useEffect(() => setPeek(null), [tank, value]);
  const shown = peek ?? value, won = tierWon(shown, open, best), locked = shown > reach, name = l(TANKS[tank].name);
  const pick = (n: number): void => { sfx('click'); if (guest || n > open) setPeek(n === value ? null : n); else { setPeek(null); onChange(n); } };
  const state = (n: number): string => t(tierWon(n, open, best) ? 'tier.won' : n <= reach ? 'tier.open' : 'tier.locked');
  return (
    <section className="tiers sheet">
      <header><h3>{t('garage.difficulty')}</h3><p>{open < MAX_DIFFICULTY ? <><Icon name="lock" size="1.15em" />{t('tier.how', { n: open, next: open + 1 })}</> : best >= MAX_DIFFICULTY ? <><Icon name="crown" size="1.3em" />{t('tier.allWon', { tank: name })}</> : t('tier.allOpen')}</p></header>
      <div className="ladder" role="group" aria-label={t('garage.difficulty')}>
        {TIERS.map((n) => {
          const done = tierWon(n, open, best);
          return <button type="button" key={n} style={{ '--n': n } as React.CSSProperties} className={`tier ${done ? 'won' : n <= reach ? 'open' : n === reach + 1 ? 'next' : 'far'} ${n === value ? 'on' : ''} ${n === peek ? 'peek' : ''}`} aria-pressed={n === value} aria-label={`${t('tier.n', { n })}, ${state(n)}`} onClick={() => pick(n)}>
            <b className="wide">{n}</b>{done ? <Icon name="medal" size={20} /> : n > reach ? <Icon name="lock" size={16} /> : null}</button>;
        })}
      </div>
      <div className={`tier-card ${locked ? 'locked' : ''}`} aria-live="polite">
        <p className="tier-head"><b className="wide">{t('tier.n', { n: shown })}</b><span className={`tier-state ${won ? 'won' : ''}`}><Icon name={won ? 'medal' : locked ? 'lock' : 'floor'} size={20} />{state(shown)}</span>{shown > 0 && <span className="tier-xp">{t('tier.xp', { n: shown * XP.perDifficultyPct })}</span>}</p>
        <p className="tier-what">{text(shown)}</p>
        {shown > 1 && <details className="tier-also" open={roomy}><summary>{t('tier.also', { n: shown - 1 })}</summary><ul>{TIERS.slice(1, shown).reverse().map((n) => <li key={n}>{text(n)}</li>)}</ul></details>}
        {locked && !guest && <p className="note">{t('tier.how', { n: shown - 1, next: shown })}</p>}
        {guest && <p className="note">{value + 1 > open && value < MAX_DIFFICULTY ? t('tier.guestGain', { n: value + 1, tank: name }) : t('tier.guest')}</p>}
      </div>
    </section>
  );
}
