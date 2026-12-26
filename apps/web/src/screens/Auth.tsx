import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { LIMITS } from '@angle-mort/server/protocol';
import { api, errorCode, type ClientError } from '../net/api.ts';
import { errorText, useI18n } from '../i18n/index.ts';
import { go, query, readToken, useToken } from '../router.ts';
import { useSession } from '../store/session.ts';
import { Btn, Field, Sheet, Spinner } from '../ui/kit.tsx';
import { Link, Page } from '../ui/Page.tsx';

/** Adresse demandée avant la connexion ; seulement un chemin interne. */
const nextPath = (): string => { const n = query('next'); return n && /^\/(?!\/)/.test(n) ? n : '/'; };
/** Un jeton d'e-mail attend dans le fragment pendant la connexion : jamais dans la requête, que les journaux du serveur gardent. */
const tokenHash = (token = readToken(location)): string => (token ? `#token=${encodeURIComponent(token)}` : '');
const keepNext = (to: string): string => (query('next') ? `${to}?next=${encodeURIComponent(nextPath())}${tokenHash()}` : to);

function useSubmit(run: () => Promise<void>): { busy: boolean; error: ClientError | null; submit: (e: FormEvent) => void; setError: (e: ClientError | null) => void } {
  const [busy, setBusy] = useState(false), [error, setError] = useState<ClientError | null>(null);
  return {
    busy, error, setError,
    submit: (e) => { e.preventDefault(); if (busy) return; setBusy(true); setError(null); run().catch((x: unknown) => setError(errorCode(x))).finally(() => setBusy(false)); },
  };
}
function FormSheet({ children, onSubmit, error }: { children: ReactNode; onSubmit: (e: FormEvent) => void; error: ClientError | null }) {
  const { lang } = useI18n();
  return <Sheet as="form" className="form" onSubmit={onSubmit} noValidate>{error && <p className="form-error" role="alert">{errorText(lang, error)}</p>}{children}</Sheet>;
}

export function Login() {
  const { t } = useI18n(), setMe = useSession((s) => s.setMe);
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const f = useSubmit(async () => { const { me } = await api.login({ email: email.trim(), password }); setMe(me); go(nextPath() + tokenHash(), { replace: true }); });
  return (
    <Page title={t('auth.login')}><FormSheet onSubmit={f.submit} error={f.error}>
      <Field label={t('auth.email')} type="email" autoComplete="username" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      <Field label={t('auth.password')} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      <Btn kind="arrow" type="submit" busy={f.busy} disabled={!email || !password}>{t('auth.login')}</Btn>
      <p className="form-links"><Link to="/forgot">{t('auth.forgot')}</Link><Link to={keepNext('/register')}>{t('auth.noAccount')}</Link></p>
    </FormSheet></Page>
  );
}
export function Register() {
  const { t, lang } = useI18n(), setMe = useSession((s) => s.setMe);
  const [v, setV] = useState({ email: '', name: '', password: '', terms: false }), [tried, setTried] = useState(false);
  const bad = { email: !/^\S+@\S+\.\S+$/.test(v.email.trim()), name: v.name.trim().length < LIMITS.nameMin || v.name.trim().length > LIMITS.nameMax, password: v.password.length < LIMITS.passwordMin };
  const f = useSubmit(async () => {
    setTried(true);
    if (bad.email || bad.name || bad.password || !v.terms) return;
    const { me } = await api.register({ email: v.email.trim(), password: v.password, name: v.name.trim(), lang, acceptTerms: true });
    setMe(me);
    go(query('next') ? nextPath() + tokenHash() : me.emailVerified ? '/' : '/verify', { replace: true });
  });
  return (
    <Page title={t('auth.register')}><FormSheet onSubmit={f.submit} error={f.error}>
      <Field label={t('auth.email')} type="email" autoComplete="email" inputMode="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} error={tried && bad.email ? t('auth.badEmail') : null} autoFocus />
      <Field label={t('auth.name')} autoComplete="nickname" maxLength={LIMITS.nameMax} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} hint={t('auth.nameHint', { min: LIMITS.nameMin, max: LIMITS.nameMax })} error={tried && bad.name ? t('err.bad-name') : null} />
      <Field label={t('auth.password')} type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} hint={t('auth.passwordHint', { n: LIMITS.passwordMin })} error={tried && bad.password ? t('err.weak-password') : null} />
      <label className="check"><input type="checkbox" checked={v.terms} onChange={(e) => setV({ ...v, terms: e.target.checked })} /><span>{t('auth.accept')} <Link to="/terms">{t('legal.terms')}</Link>, <Link to="/privacy">{t('legal.privacy')}</Link>{tried && !v.terms && <b className="bad"> {t('auth.mustAccept')}</b>}</span></label>
      <Btn kind="arrow" type="submit" busy={f.busy}>{t('auth.register')}</Btn>
      <p className="form-links"><Link to={keepNext('/login')}>{t('auth.haveAccount')}</Link></p>
    </FormSheet></Page>
  );
}
export function Verify() {
  const { t, lang } = useI18n(), { me, setMe, status } = useSession();
  const token = useToken(), tried = useRef<string | null>(null);
  const [state, setState] = useState<'wait' | 'ok' | ClientError>('wait'), [sent, setSent] = useState(false);
  useEffect(() => {
    if (!token || tried.current === token) return;
    tried.current = token;
    setState('wait');
    api.verify(token).then(({ me: m }) => { setMe(m); setState('ok'); history.replaceState(null, '', location.pathname); }, (e: unknown) => setState(errorCode(e)));
  }, [token, setMe]);
  const resend = <Btn disabled={sent} onClick={() => void api.resend().then(() => setSent(true), (e: unknown) => setState(errorCode(e)))}>{t(sent ? 'auth.resent' : 'auth.resend')}</Btn>;
  const done = state === 'ok' || (!token && me?.emailVerified);
  return (
    <Page title={t('auth.verifyTitle')}><Sheet className="form">
      {done ? <><p className="form-ok">{t('auth.verified')}</p><Btn kind="arrow" onClick={() => go('/')}>{t('auth.toGame')}</Btn></>
        : token && state === 'wait' ? <Spinner label={t('auth.verifying')} />
          // Lien ouvert dans un navigateur qui n'est pas connecté à ce compte : on revient ici après la connexion.
          : token && state === 'unauthorized' ? <><p>{t('auth.needLogin')}</p><Btn kind="arrow" onClick={() => go(`/login?next=/verify${tokenHash(token)}`)}>{t('auth.login')}</Btn></>
          : token || state !== 'wait' ? <><p className="form-error" role="alert">{errorText(lang, state)}</p>{me && resend}<Btn kind="plain" onClick={() => go('/')}>{t('ui.home')}</Btn></>
            : me ? <><p>{t('auth.verifySent', { email: me.email })}</p>{resend}<Btn kind="arrow" onClick={() => go('/')}>{t('auth.toGame')}</Btn></>
              : status === 'loading' ? <Spinner label={t('ui.loading')} /> : <><p>{t('auth.needLogin')}</p><Btn kind="arrow" onClick={() => go('/login?next=/verify')}>{t('auth.login')}</Btn></>}
    </Sheet></Page>
  );
}
export function Forgot() {
  const { t } = useI18n(), [email, setEmail] = useState(''), [sent, setSent] = useState(false);
  const f = useSubmit(async () => { await api.forgot(email.trim()); setSent(true); });
  return (
    <Page title={t('auth.forgotTitle')} back="/login"><FormSheet onSubmit={f.submit} error={f.error}>
      {sent ? <><p className="form-ok">{t('auth.forgotSent', { email: email.trim() })}</p><Btn onClick={() => go('/login')}>{t('auth.login')}</Btn></> : <>
        <p>{t('auth.forgotText')}</p>
        <Field label={t('auth.email')} type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <Btn kind="arrow" type="submit" busy={f.busy} disabled={!email}>{t('auth.sendLink')}</Btn></>}
    </FormSheet></Page>
  );
}
export function Reset() {
  const { t } = useI18n(), setMe = useSession((s) => s.setMe), token = useToken() ?? '';
  const [password, setPassword] = useState('');
  const f = useSubmit(async () => { const { me } = await api.reset(token, password); setMe(me); go('/', { replace: true }); });
  return (
    <Page title={t('auth.resetTitle')} back="/login"><FormSheet onSubmit={f.submit} error={token ? f.error : 'bad-token'}>
      <p>{t('auth.resetText')}</p>
      <Field label={t('auth.newPassword')} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint={t('auth.passwordHint', { n: LIMITS.passwordMin })} autoFocus />
      <Btn kind="arrow" type="submit" busy={f.busy} disabled={!token || password.length < LIMITS.passwordMin}>{t('auth.saveNew')}</Btn>
      {(!token || f.error === 'bad-token') && <p className="form-links"><Link to="/forgot">{t('auth.askAgain')}</Link></p>}
    </FormSheet></Page>
  );
}
