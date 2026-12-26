import { useEffect } from 'react';
import { TANKS, type TankLook } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { Scene } from '../art/scenes.tsx';
import { explosion } from '../art/svg.ts';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { api } from '../net/api.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { Btn, Sheet } from '../ui/kit.tsx';
import { LangSwitch, Link } from '../ui/Page.tsx';

const FOE: TankLook = { size: 'l', hull: 'bunker', turret: 'tower', gun: 'short', paint: '#5f7687', accent: '#9fb2bf', camo: 'stripes', extras: ['antenna', 'tools'] };

/** Couvercle de boîte : l'obus ricoche sur la forteresse et finit dans le O de MORT. */
/** Ciel imprimé en aplats : canard, filet blanc, soleil, mandarine. */
const SKY: [number, string][] = [[0, '#075363'], [0.17, '#075363'], [0.17, '#0b7285'], [0.4, '#0b7285'], [0.4, '#f3f8f5'], [0.425, '#f3f8f5'], [0.425, '#ffc91f'], [0.56, '#ffc91f'], [0.56, '#ff7a24'], [1, '#ff7a24']];
export function BoxLid({ small }: { small?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={`lid ${small ? 'lid-small' : ''}`}>
      <div className="lid-face">
        <svg className="lid-bg" viewBox="0 0 900 620" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs><linearGradient id="lid-sky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="126" y2="630">{SKY.map(([at, c], i) => <stop key={i} offset={at} stopColor={c} />)}</linearGradient></defs>
          <rect width="900" height="620" fill="url(#lid-sky)" />
          <path d="M0 330C120 280 210 340 330 310S560 270 690 318 840 290 900 312V620H0Z" fill="#d94f12" /><path d="M0 330C120 280 210 340 330 310S560 270 690 318 840 290 900 312" fill="none" stroke="#ffc91f" strokeWidth="5" />
          <path d="M0 420C160 388 300 432 470 404S760 400 900 424V620H0Z" fill="#7d2c14" /><path d="M0 520C200 490 460 530 900 500V620H0Z" fill="#0b2c38" />
          <g fill="#7d2c14"><path d="M396 330v-84l18-8 10-34 20 6 14-22 22 14 14 32 16 4v92z" /><path d="M640 336v-40h16v-22h22v62z" /></g><g fill="#ffc91f"><path d="M412 262h16v22h-16zM446 262h16v22h-16zM446 298h16v18h-16z" /></g>
        </svg>
        <div className="lid-tank lid-a"><TankSprite look={TANKS.casemate.look} asset="tank/casemate" ground /></div>
        <div className="lid-tank lid-b"><TankSprite look={FOE} asset="enemy/forteresse" flip ground /></div>
        <h1 className="lid-title" aria-label="Angle Mort"><span aria-hidden="true">ANGLE</span><span aria-hidden="true">M<svg viewBox="0 0 100 100" className="lid-hole"><circle cx="50" cy="50" r="47" /><path d="M50 14L58 30 74 20 70 38 88 40 74 52 86 66 68 66 68 84 54 72 42 86 38 69 20 74 28 57 12 48 29 41 22 24 40 31Z" fill="#14100c" /><circle cx="50" cy="51" r="19" fill="#d43f12" /></svg>RT</span></h1>
        <svg className="lid-shot" viewBox="0 0 900 600" aria-hidden="true" fill="none">
          <path d="M430 364L648 348" stroke="#fff7e4" strokeWidth="9" /><path d="M430 364L648 348" stroke="#d43f12" strokeWidth="5" strokeDasharray="16 8" /><path d="M648 348L376 196" stroke="#fff7e4" strokeWidth="9" /><path d="M648 348L376 196" stroke="#d43f12" strokeWidth="5" strokeDasharray="16 8" />
          <g dangerouslySetInnerHTML={{ __html: explosion(648, 348, 46, 11) + explosion(424, 365, 30, 5) }} />
        </svg>
        <p className="lid-scale">1/35</p>
      </div>
      <div className="lid-side"><span>{t('title.side')}</span></div>
    </div>
  );
}

export function Title() {
  const { t } = useI18n();
  const { me, status, setMe, refresh } = useSession();
  useEffect(() => playMusic('menu'), []);
  return (
    <div className="title">
      <Scene act={1} kind="title" />
      <div className="title-in">
        <BoxLid />
        <Sheet as="section" className="title-menu">
          {status === 'offline' && <div className="title-warn"><p>{t('title.offline')}</p><Btn small onClick={() => void refresh()}>{t('ui.retry')}</Btn></div>}
          {me ? <>
            <p className="title-hello">{t('title.hello', { name: me.name })}</p>
            {!me.emailVerified && <VerifyNote />}
            {me.lobby && <Btn kind="arrow" onClick={() => go(`/j/${me.lobby}`)}>{t('title.resume')}</Btn>}
            <Btn kind={me.lobby ? 'paper' : 'arrow'} onClick={() => go('/play')}>{t('title.solo')}</Btn>
            <Btn kind="paper" icon="users" onClick={() => go('/coop')}>{t('title.coop')}</Btn>
          </> : <>
            <p className="title-pitch">{t('title.pitch')}</p>
            <Btn kind="arrow" onClick={() => go('/register')}>{t('title.start')}</Btn>
            <Btn kind="paper" onClick={() => go('/login')}>{t('auth.login')}</Btn>
          </>}
          <ul className="title-links">
            <li><Link to="/help"><Icon name="help" size={24} />{t('help.title')}</Link></li>
            <li><Link to="/collection"><Icon name="book" size={24} />{t('collection.title')}</Link></li>
            {me && <li><Link to="/history"><Icon name="medal" size={24} />{t('history.title')}</Link></li>}
            <li><Link to="/settings"><Icon name="gear" size={24} />{t('settings.title')}</Link></li>
            {me && <li><button type="button" onClick={() => void api.logout().then(() => setMe(null))}><Icon name="logout" size={24} />{t('auth.logout')}</button></li>}
          </ul>
          <footer className="title-foot"><Link to="/privacy">{t('legal.privacy')}</Link><Link to="/terms">{t('legal.terms')}</Link><Link to="/legal">{t('legal.legal')}</Link><LangSwitch /></footer>
        </Sheet>
      </div>
    </div>
  );
}
function VerifyNote() {
  const { t } = useI18n();
  return <p className="title-warn"><Icon name="mail" size={22} /> <span>{t('title.verify')} <Link to="/verify">{t('auth.resend')}</Link></span></p>;
}
