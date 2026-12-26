import { useCallback, useEffect, useState } from 'react';
import { TANKS, type TankId } from '@angle-mort/engine';
import type { LobbyState, PublicLobby, Visibility } from '@angle-mort/server/protocol';
import { url } from '../base.ts';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { playMusic, sfx } from '../audio/audio.ts';
import { SeatMark } from '../combat/UnitView.tsx';
import { errorText, useI18n } from '../i18n/index.ts';
import { api, errorCode } from '../net/api.ts';
import { go } from '../router.ts';
import { detach, send } from '../store/game.ts';
import { useSession } from '../store/session.ts';
import { toast } from '../store/toast.ts';
import { Btn, Choice, Empty, Field, Sheet, Spinner } from '../ui/kit.tsx';
import { Bubbles, SignalPad } from '../ui/coop.tsx';
import { Page } from '../ui/Page.tsx';
import { Tiers } from '../ui/Tiers.tsx';
import { PHONE, useMedia } from '../ui/useMedia.ts';
import { TankPicker } from './Garage.tsx';

export function CoopHub() {
  const { t, l, lang } = useI18n(), { me, refresh } = useSession();
  const [list, setList] = useState<PublicLobby[] | null>(null), [failed, setFailed] = useState(false);
  const [code, setCode] = useState(''), [vis, setVis] = useState<Visibility>('private'), [max, setMax] = useState(4), [busy, setBusy] = useState(false);
  const load = useCallback(() => api.lobbies().then((r) => { setList(r.lobbies); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => { playMusic('menu'); void load(); const i = setInterval(() => { if (!document.hidden) void load(); }, 6000); return () => clearInterval(i); }, [load]);
  const create = (): void => { setBusy(true); api.createLobby({ visibility: vis, difficulty: 0, maxPlayers: max, tank: 'casemate' }).then((r) => { void refresh(); go(`/j/${r.code}`); }, (e: unknown) => { toast(errorText(lang, errorCode(e)), 'bad'); setBusy(false); }); };
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return (
    <Page title={t('coop.title')} wide className="page-coop">
      {me?.lobby && <Sheet className="coop-back"><p>{t('coop.already')}</p><Btn kind="red" onClick={() => go(`/j/${me.lobby}`)}>{t('title.resume')}</Btn></Sheet>}
      <div className="coop-cols">
        <Sheet as="section"><h2>{t('coop.create')}</h2>
          <Choice label={t('coop.visibility')} value={vis} onChange={setVis} options={[{ value: 'private', label: t('coop.private') }, { value: 'public', label: t('coop.public') }]} /><p className="note">{t(vis === 'private' ? 'coop.privateHint' : 'coop.publicHint')}</p>
          <Choice label={t('coop.size')} value={max} onChange={setMax} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} />
          <Btn kind="arrow" busy={busy} onClick={create}>{t('coop.open')}</Btn>
          <form className="join-form" onSubmit={(e) => { e.preventDefault(); if (clean.length >= 4) go(`/j/${clean}`); }}><Field label={t('coop.haveCode')} value={code} onChange={(e) => setCode(e.target.value)} placeholder="K7PQ4N" maxLength={8} autoCapitalize="characters" autoComplete="off" spellCheck={false} /><Btn type="submit" disabled={clean.length < 4}>{t('coop.join')}</Btn></form>
        </Sheet>
        <Sheet as="section"><header className="sec-head"><h2>{t('coop.publicList')}</h2><Btn small onClick={() => void load()}>{t('ui.refresh')}</Btn></header>
          {failed ? <Empty icon="plug"><p>{t('err.network')}</p></Empty> : !list ? <Spinner label={t('ui.loading')} /> : list.length === 0 ? <Empty icon="users"><p>{t('coop.noPublic')}</p></Empty>
            : <ul className="lobby-list">{list.map((x) => <li key={x.code}><div><b>{t('coop.hostOf', { name: x.host })}</b><span>{x.players.map((p) => `${p.name} (${l(TANKS[p.tank].name)})`).join(', ')}</span></div><span className="lobby-n"><Icon name="users" size={20} />{x.players.length}/{x.maxPlayers}</span><span className="lobby-n" title={t('garage.difficulty')}><Icon name="medal" size={20} />{x.difficulty}</span><Btn small kind="red" onClick={() => go(`/j/${x.code}`)}>{t('coop.join')}</Btn></li>)}</ul>}
        </Sheet>
      </div>
    </Page>
  );
}

/** Salle d'attente : chacun choisit son tank, l'hôte règle la partie et lance. */
export function LobbyRoom({ lobby }: { lobby: LobbyState }) {
  const { t, l } = useI18n(), me = useSession((s) => s.me), phone = useMedia(PHONE);
  const mine = lobby.players.find((p) => p.id === me?.id), host = !!mine?.host;
  const others = lobby.players.filter((p) => p.id !== me?.id), allReady = others.every((p) => p.ready);
  useEffect(() => playMusic('menu'), []);
  if (!mine) return <Page title={t('lobby.title')}><Sheet className="form"><p>{t('lobby.out')}</p><Btn kind="arrow" onClick={() => { detach(); go('/coop'); }}>{t('coop.title')}</Btn></Sheet></Page>;
  const link = location.origin + url(`/j/${lobby.code}`);
  const share = async (): Promise<void> => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Angle Mort', text: t('lobby.shareText'), url: link });
      else { await navigator.clipboard.writeText(link); toast(t('lobby.copied'), 'good'); }
    } catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) toast(link); }
  };
  const taken: Partial<Record<TankId, string>> = {};
  for (const p of others) taken[p.tank] = taken[p.tank] ? `${taken[p.tank]}, ${p.name}` : p.name;
  return (
    <Page title={t('lobby.title')} wide back="/coop" className="page-lobby">
      <Sheet as="section" className="crew">
        <div className="crew-code"><span>{t('lobby.code')}</span><b className="wide">{lobby.code}</b><Btn small icon="link" onClick={() => void share()}>{t('lobby.copy')}</Btn></div>
        <ul className="crew-list">
          {lobby.players.map((p, i) => <li key={p.id} className={p.connected ? '' : 'away'}><SeatMark i={i} /><span className="crew-tank"><TankSprite look={TANKS[p.tank].look} asset={`tank/${p.tank}`} /></span><div><b>{p.name}</b>{p.host && <Icon name="crown" size="1.3em" title={t('lobby.host')} />}<small>{l(TANKS[p.tank].name)}</small></div>
            <span className={`crew-state ${p.ready || p.host ? 'ok' : ''}`}>{!p.connected ? t('coop.away') : p.host ? t('lobby.host') : p.ready ? <><Icon name="check" size="1em" /> {t('lobby.ready')}</> : t('lobby.notReady')}</span>
            {host && !p.host && <button type="button" className="kick" aria-label={t('lobby.kick', { name: p.name })} title={t('lobby.kick', { name: p.name })} onClick={() => { sfx('click'); send({ m: 'lobby', op: 'kick', player: p.id }); }}><Icon name="close" size={16} /></button>}</li>)}
          {Array.from({ length: Math.max(0, lobby.maxPlayers - lobby.players.length) }, (_, i) => <li key={`e${i}`} className="free">{t('lobby.free')}</li>)}
        </ul>
        {host && <div className="crew-conf"><Choice label={t('coop.visibility')} value={lobby.visibility} onChange={(visibility) => send({ m: 'lobby', op: 'config', visibility })} options={[{ value: 'private', label: t('coop.private') }, { value: 'public', label: t('coop.public') }]} /><Choice label={t('coop.size')} value={lobby.maxPlayers} onChange={(maxPlayers) => send({ m: 'lobby', op: 'config', maxPlayers })} options={[2, 3, 4].map((n) => ({ value: n, label: String(n), disabled: n < lobby.players.length }))} /></div>}
      </Sheet>
      <TankPicker value={mine.tank} onChange={(tank) => send({ m: 'lobby', op: 'tank', tank })} best={me?.best} xp={me?.xp} taken={taken} />
      <div className="garage-go"><Tiers tank={mine.tank} value={lobby.difficulty} open={host ? Math.max(lobby.difficulty, me?.unlocked[mine.tank] ?? 0) : me?.unlocked[mine.tank] ?? 0} best={me?.best[mine.tank]} guest={!host} onChange={(difficulty) => send({ m: 'lobby', op: 'config', difficulty })} />
        <div className="lobby-go"><SignalPad />
          {host ? <Btn kind="arrow" className="big" disabled={!allReady} onClick={() => { sfx('ready'); send({ m: 'lobby', op: 'start' }); }}>{t(allReady ? 'lobby.start' : 'lobby.waitReady')}</Btn>
            : <Btn kind="arrow" className={`big ${mine.ready ? 'is-ready' : ''}`} onClick={() => { sfx('ready'); send({ m: 'lobby', op: 'ready', on: !mine.ready }); }}>{t(mine.ready ? 'lobby.unready' : 'lobby.imReady')}</Btn>}
          <Btn kind="plain" onClick={() => { send({ m: 'lobby', op: 'leave' }); setTimeout(() => { detach(); void useSession.getState().refresh(); }, 200); go('/coop'); }}>{t(phone ? 'lobby.leaveShort' : 'lobby.leave')}</Btn></div></div>
      <Bubbles seats={lobby.players.map((p, index) => ({ id: p.id, name: p.name, index }))} />
    </Page>
  );
}
