/** Niveau d'un tank : repère numéroté et règle graduée qui se remplit de peinture. */
import { LEVEL_XP, levelProgress, TANKS, type TankId } from '@angle-mort/engine';
import { useI18n } from '../i18n/index.ts';

/** Règle d'expérience du niveau en cours. `from` : part déjà acquise avant la partie, plus sombre que le gain. */
export function XpBar({ xp, from }: { xp: number; from?: number }) {
  const { t, lang } = useI18n(), { have, need, level } = levelProgress(xp);
  const pct = need ? Math.min(100, (have / need) * 100) : 100, before = from === undefined ? undefined : levelProgress(from);
  const old = need && before?.level === level ? (before.have / need) * 100 : 0;
  return (
    <span className={`xpbar ${need ? '' : 'full'}`} role="meter" aria-valuemin={0} aria-valuemax={need || 1} aria-valuenow={need ? have : 1} aria-label={need ? t('xp.aria', { n: have.toLocaleString(lang), max: need.toLocaleString(lang) }) : t('xp.max')}>
      <span className="xpbar-fill" style={{ width: `${pct}%` }} />{old > 0 && <span className="xpbar-old" style={{ width: `${old}%` }} />}<span className="xpbar-ticks" />
    </span>
  );
}
export const LevelTag = ({ n }: { n: number }) => <span className="lvl wide" aria-hidden="true">{n}</span>;
/** « 250 / 400 XP », ou le niveau maximum. */
export function XpCount({ xp }: { xp: number }) {
  const { t, lang } = useI18n(), { have, need } = levelProgress(xp);
  return <span className="xp-count">{need ? t('xp.of', { n: have.toLocaleString(lang), max: need.toLocaleString(lang) }) : t('xp.max')}</span>;
}
export function LevelLine({ xp, from }: { xp: number; from?: number }) {
  const { t } = useI18n(), { level } = levelProgress(xp);
  return <div className="lvl-line"><LevelTag n={level} /><span className="lvl-text"><b>{t('xp.level', { n: level })}</b><XpCount xp={xp} /></span><XpBar xp={xp} {...(from !== undefined && { from })} /></div>;
}
/** Ce qu'il reste à gagner avant un niveau donné. */
export function XpToGo({ xp, level, tank }: { xp: number; level: number; tank: TankId }) {
  const { t, l, lang } = useI18n();
  return <>{t('xp.toGo', { n: Math.max(0, (LEVEL_XP[level - 1] ?? 0) - xp).toLocaleString(lang), level, tank: l(TANKS[tank].name) })}</>;
}
