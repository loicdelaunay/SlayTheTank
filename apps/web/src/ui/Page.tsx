import { useEffect, type ReactNode } from 'react';
import { url } from '../base.ts';
import { Icon } from '../art/icons.tsx';
import { Scene } from '../art/scenes.tsx';
import { useI18n } from '../i18n/index.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { useSettings } from '../store/settings.ts';

/** Lien interne : vraie adresse, navigation sans rechargement. */
export function Link({ to, children, className }: { to: string; children: ReactNode; className?: string }) {
  return <a href={url(to)} className={className} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); go(to); }}>{children}</a>;
}

/** Page hors partie : en-tête de notice, contenu sur tapis de découpe. */
export function Page({ title, children, wide, className, back = '/' }: { title: string; children: ReactNode; wide?: boolean; className?: string; back?: string }) {
  const { t } = useI18n();
  const me = useSession((s) => s.me);
  useEffect(() => { document.title = title === 'Angle Mort' ? title : `${title} | Angle Mort`; return () => { document.title = 'Angle Mort'; }; }, [title]);
  return (
    <div className={`page ${className ?? ''}`}>
      <Scene act={1} kind="map" />
      <header className="page-head"><Link to={back} className="page-back"><Icon name="back" size={26} /><span>{t('ui.back')}</span></Link><h1>{title}</h1>{me ? <Link to="/settings" className="page-me"><Icon name="user" size={22} /><span>{me.name}</span></Link> : <LangSwitch />}</header>
      <main className={`page-main ${wide ? 'page-wide' : ''}`}>{children}</main>
    </div>
  );
}
export function LangSwitch() {
  const { lang } = useI18n();
  const set = useSettings((s) => s.set);
  return <button type="button" className="lang-switch" onClick={() => set({ lang: lang === 'fr' ? 'en' : 'fr' })} lang={lang === 'fr' ? 'en' : 'fr'}>{lang === 'fr' ? 'English' : 'Français'}</button>;
}
