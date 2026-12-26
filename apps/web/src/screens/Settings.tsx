import { useState } from 'react';
import { LIMITS } from '@angle-mort/server/protocol';
import { sfx } from '../audio/audio.ts';
import { errorText, useI18n } from '../i18n/index.ts';
import { api, errorCode } from '../net/api.ts';
import { go } from '../router.ts';
import { useSession } from '../store/session.ts';
import { tipsOn, tipsSeen, useSettings, type AnimSpeed, type TextSize } from '../store/settings.ts';
import { toast } from '../store/toast.ts';
import { Btn, Choice, Field, Modal, Sheet } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <label className="slider"><span>{label}</span><input type="range" min={0} max={100} step={5} value={Math.round(value * 100)} style={{ '--v': `${value * 100}%` } as React.CSSProperties} onChange={(e) => onChange(Number(e.target.value) / 100)} onPointerUp={() => sfx('ricochet')} /><output>{Math.round(value * 100)}</output></label>;
}
/** Réglages de confort, aussi ouverts depuis la partie. */
export function SettingsPanel() {
  const { t, lang } = useI18n(), s = useSettings(), { me, setMe } = useSession();
  const id = me?.id ?? '', tips = tipsOn(s.tips, me?.unlocked), replay = (): void => s.set({ tips: true, tipsSeen: { ...s.tipsSeen, [id]: [] } });
  const toggle = (on: boolean): { value: 1 | 0; label: string }[] => [{ value: 1, label: t(on ? 'ui.on' : 'ui.yes') }, { value: 0, label: t(on ? 'ui.off' : 'ui.no') }];
  return (
    <div className="settings">
      <Choice label={t('settings.lang')} value={lang} onChange={(l) => { s.set({ lang: l }); if (me) api.patchMe({ lang: l }).then((r) => setMe(r.me), () => undefined); }} options={[{ value: 'fr', label: 'Français' }, { value: 'en', label: 'English' }]} />
      <div className="sliders"><Slider label={t('settings.master')} value={s.muted ? 0 : s.master} onChange={(master) => s.set({ master, muted: false })} /><Slider label={t('settings.music')} value={s.music} onChange={(music) => s.set({ music })} /><Slider label={t('settings.sfx')} value={s.sfx} onChange={(v) => s.set({ sfx: v })} /></div>
      <Choice<AnimSpeed> label={t('settings.speed')} value={s.speed} onChange={(speed) => s.set({ speed })} options={[{ value: 1, label: t('settings.speed1') }, { value: 2, label: t('settings.speed2') }, { value: 4, label: t('settings.speed4') }]} />
      <Choice label={t('settings.motion')} value={s.reduceMotion === null ? 'auto' : s.reduceMotion ? 'on' : 'off'} onChange={(v) => s.set({ reduceMotion: v === 'auto' ? null : v === 'on' })} options={[{ value: 'auto', label: t('settings.motionAuto') }, { value: 'on', label: t('ui.yes') }, { value: 'off', label: t('ui.no') }]} />
      <Choice<TextSize> label={t('settings.text')} value={s.textSize} onChange={(textSize) => s.set({ textSize })} options={[{ value: 's', label: t('settings.textS') }, { value: 'm', label: t('settings.textM') }, { value: 'l', label: t('settings.textL') }]} />
      <Choice label={t('settings.confirmEnd')} value={s.confirmEnd ? 1 : 0} onChange={(v) => s.set({ confirmEnd: v === 1 })} options={toggle(false)} />
      <Choice label={t('settings.cursors')} value={s.cursors ? 1 : 0} onChange={(v) => s.set({ cursors: v === 1 })} options={toggle(false)} />
      <div className="tips-set"><Choice label={t('settings.tips')} value={tips ? 1 : 0} onChange={(v) => (v ? replay() : s.set({ tips: false }))} options={toggle(false)} />{tips && tipsSeen(s, id).length > 0 && <Btn small kind="plain" onClick={() => { replay(); toast(t('settings.tipsReset'), 'good'); }}>{t('settings.tipsAgain')}</Btn>}</div>
    </div>
  );
}

export function SettingsPage() {
  const { t, lang } = useI18n(), { me, setMe } = useSession();
  const [name, setName] = useState(me?.name ?? ''), [cur, setCur] = useState(''), [next, setNext] = useState(''), [del, setDel] = useState(false), [pw, setPw] = useState(''), [busy, setBusy] = useState(false);
  const run = (job: () => Promise<unknown>, ok: string): void => { setBusy(true); job().then(() => toast(ok, 'good'), (e: unknown) => toast(errorText(lang, errorCode(e)), 'bad')).finally(() => setBusy(false)); };
  const download = async (): Promise<void> => {
    const blob = new Blob([JSON.stringify(await api.exportMe(), null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'angle-mort-mes-donnees.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  return (
    <Page title={t('settings.title')} wide className="page-settings">
      <Sheet as="section"><h2>{t('settings.game')}</h2><SettingsPanel /></Sheet>
      {me && <Sheet as="section" className="account"><h2>{t('settings.account')}</h2><p>{me.email}{me.emailVerified ? '' : ` (${t('settings.unverified')})`}</p>
        <form onSubmit={(e) => { e.preventDefault(); run(async () => setMe((await api.patchMe({ name: name.trim() })).me), t('settings.saved')); }}><Field label={t('auth.name')} value={name} maxLength={LIMITS.nameMax} onChange={(e) => setName(e.target.value)} /><Btn type="submit" busy={busy} disabled={name.trim() === me.name || name.trim().length < LIMITS.nameMin}>{t('ui.save')}</Btn></form>
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api.patchMe({ password: { current: cur, next } }); setCur(''); setNext(''); }, t('settings.passwordSaved')); }}><input type="text" hidden autoComplete="username" defaultValue={me.email} /><Field label={t('settings.current')} type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /><Field label={t('auth.newPassword')} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} hint={t('auth.passwordHint', { n: LIMITS.passwordMin })} /><Btn type="submit" busy={busy} disabled={!cur || next.length < LIMITS.passwordMin}>{t('settings.changePassword')}</Btn></form>
        <div className="account-end"><Btn onClick={() => run(download, t('settings.exported'))}>{t('settings.export')}</Btn><Btn kind="plain" onClick={() => setDel(true)}>{t('settings.delete')}</Btn></div></Sheet>}
      {del && <Modal title={t('settings.delete')} onClose={() => setDel(false)}><p>{t('settings.deleteText')}</p><form className="form-in" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.deleteMe(pw); setMe(null); go('/'); }, t('settings.deleted')); }}><Field label={t('auth.password')} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /><div className="row-end"><Btn onClick={() => setDel(false)}>{t('ui.cancel')}</Btn><Btn kind="red" type="submit" busy={busy} disabled={!pw}>{t('settings.deleteYes')}</Btn></div></form></Modal>}
    </Page>
  );
}
