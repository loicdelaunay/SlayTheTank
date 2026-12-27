import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { RunView } from '@angle-mort/engine';
import { ArtDefs } from './art/defs.tsx';
import { useManifest } from './art/manifest.ts';
import { playMusic, unlockAudio, type Track } from './audio/audio.ts';
import { Combat } from './combat/Combat.tsx';
import { errorText, useI18n } from './i18n/index.ts';
import { api, errorCode } from './net/api.ts';
import { go, lobbyCode, usePath } from './router.ts';
import { CollectionPage, HistoryPage } from './screens/Archive.tsx';
import { Forgot, Login, Register, Reset, Verify } from './screens/Auth.tsx';
import { CoopHub, LobbyRoom } from './screens/Coop.tsx';
import { End } from './screens/End.tsx';
import { Play } from './screens/Garage.tsx';
import { HelpPage } from './screens/Help.tsx';
import { LegalPage } from './screens/Legal.tsx';
import { EventRoom, MapRoom, RestRoom, RewardRoom, ShopRoom } from './screens/Rooms.tsx';
import { SettingsPage } from './screens/Settings.tsx';
import { Title } from './screens/Title.tsx';
import { attach, detach, fighting, useGame } from './store/game.ts';
import { rememberRun, wasPlaying } from './store/lastRun.ts';
import { useSession } from './store/session.ts';
import { useSettings } from './store/settings.ts';
import { toast, useToasts } from './store/toast.ts';
import { Curtain } from './ui/Curtain.tsx';
import { Btn, Sheet, Spinner } from './ui/kit.tsx';
import { Page } from './ui/Page.tsx';
import { useOptionKeys } from './ui/optionKeys.tsx';
import { hideTips, TipLayer } from './ui/tip.tsx';

export function trackFor(v: RunView): Track {
  if (v.phase === 'combat') return v.combat?.kind === 'boss' ? `boss-${v.act}` : v.combat?.kind === 'elite' ? 'elite' : `combat-${v.act}`;
  if (v.phase === 'shop' || v.phase === 'rest' || v.phase === 'event') return v.phase;
  if (v.phase === 'victory' || v.phase === 'defeat') return v.phase;
  return `map-${v.act}`;
}

/** Écran de la partie. Le combat reste affiché le temps que ses dernières animations se terminent. */
export function RunScreen() {
  const view = useGame((s) => s.view), stage = useGame((s) => s.stage), busy = useGame((s) => s.queue.length > 0), result = useGame((s) => s.result);
  const linger = !!view && !fighting(view) && busy && !!stage;
  const shown = linger ? stage : view;
  const track = shown ? trackFor(shown) : null;
  useEffect(() => { if (track) playMusic(track); }, [track]);
  useEffect(() => { hideTips(); }, [shown?.phase]);
  // Un nom par écran : quand il change, les bandes passent. Le bilan garde le sien avant et après l'arrivée du résultat.
  const ended = !linger && (!!result || shown?.phase === 'victory' || shown?.phase === 'defeat');
  const id = ended ? 'end' : shown ? `${shown.phase}-${shown.act}-${shown.nodeId}` : '';
  useOptionKeys(id || null);
  return <Curtain id={id} value={{ shown, view, result: ended ? result : null }}>{(at, screen) => {
    if (screen === 'end') return at.result ? <End view={at.view} run={at.result.run} unlocked={at.result.unlocked} progress={at.result.progress} /> : at.shown && <End view={at.shown} run={null} />;
    return at.shown && <Room view={at.shown} />;
  }}</Curtain>;
}

function Room({ view }: { view: RunView }) {
  switch (view.phase) {
    case 'combat': return view.combat ? <Combat key={`${view.act}-${view.nodeId}`} view={view} /> : null;
    case 'map': return <MapRoom view={view} />;
    case 'reward': return <RewardRoom key={view.nodeId} view={view} />;
    case 'treasure': return <RewardRoom key={view.nodeId} view={view} treasure />;
    case 'shop': return <ShopRoom key={view.nodeId} view={view} />;
    case 'rest': return <RestRoom key={view.nodeId} view={view} />;
    case 'event': return <EventRoom key={view.nodeId} view={view} />;
    case 'victory': case 'defeat': return null;
  }
}

function Session({ code }: { code: string }) {
  const { t, lang } = useI18n();
  const lobby = useGame((s) => s.lobby), view = useGame((s) => s.view), socket = useGame((s) => s.socket), replaced = useGame((s) => s.replaced), refusal = useGame((s) => s.refusal), error = useGame((s) => s.lobbyError), result = useGame((s) => s.result), slow = useGame((s) => s.slow);
  const { me, refresh } = useSession();
  useEffect(() => {
    let off = false;
    api.joinLobby(code).then(() => { if (!off) attach(code); }, (e: unknown) => { if (!off) useGame.setState({ code, lobbyError: errorCode(e) }); });
    return () => { off = true; detach(); };
  }, [code]);
  useEffect(() => { if (refusal) toast(errorText(lang, refusal.code), 'bad'); }, [refusal, lang]);
  const playing = !!view;
  useEffect(() => { if (playing) rememberRun(code); }, [playing, code]);
  // Session tombée : `me` se vide et l'écran de connexion prend le relais.
  const [refused, setRefused] = useState(false);
  useEffect(() => { let off = false; setRefused(false); if (socket === 'denied') void refresh().then(() => { if (!off) setRefused(true); }); return () => { off = true; }; }, [socket, refresh]);
  if (replaced) return <Notice title={t('net.replacedTitle')} text={t('net.replaced')} action={t('net.takeBack')} run={() => attach(code)} />;
  // Refusé alors que la session tient toujours : on le dit, au lieu d'attendre une connexion qui ne viendra pas.
  if (refused && me) return <Notice title={t('net.cannotJoin')} text={t(me.emailVerified ? 'net.refused' : 'err.email-unverified')} action={t(me.emailVerified ? 'ui.retry' : 'auth.verifyTitle')} run={() => (me.emailVerified ? attach(code) : go('/verify'))} />;
  if (result || view) return <><RunScreen />{((socket !== 'open' && socket !== 'idle') || slow) && <p className="net-lost sheet" role="status"><span className="dot" />{t(socket === 'open' ? 'net.slow' : socket === 'busy' ? 'net.busy' : 'net.lost')}</p>}</>;
  // Partie finie ou abandonnée, puis page rechargée : le salon n'existe plus, ou les alliés y jouent encore, mais le code était bon.
  const gone = error === 'not-found' ? (['net.overTitle', 'net.over'] as const) : error === 'lobby-started' ? (['net.leftTitle', 'net.left'] as const) : null;
  if (gone && !me?.lobby && wasPlaying(code)) return <Notice title={t(gone[0])} text={t(gone[1])} action={t('end.new')} run={() => go('/play')} other={t('history.title')} runOther={() => go('/history')} />;
  if (error) return <Notice title={t('net.cannotJoin')} text={errorText(lang, error)} action={t(me?.lobby && me.lobby !== code ? 'title.resume' : 'coop.title')} run={() => { void refresh(); go(me?.lobby && me.lobby !== code ? `/j/${me.lobby}` : '/coop'); }} />;
  if (lobby?.status === 'waiting') return <LobbyRoom lobby={lobby} />;
  return <Page title="Angle Mort"><Sheet className="form"><Spinner label={t(socket === 'lost' ? 'net.lost' : socket === 'busy' ? 'net.busy' : 'net.joining')} /></Sheet></Page>;
}
function Notice({ title, text, action, run, other, runOther }: { title: string; text: string; action: string; run: () => void; other?: string; runOther?: () => void }) {
  return <Page title={title}><Sheet className="form"><p>{text}</p><Btn kind="arrow" onClick={run}>{action}</Btn>{other && <Btn onClick={runOther}>{other}</Btn>}</Sheet></Page>;
}

/** Écrans réservés aux joueurs connectés : on revient ici après la connexion. */
function Members({ children }: { children: ReactNode }) {
  const { t } = useI18n(), { me, status, refresh } = useSession(), path = usePath();
  // Une invitation ouvre plutôt la création de compte, sauf pour qui était connecté : sa session vient de tomber.
  const known = useRef(false);
  useEffect(() => { if (me) known.current = true; }, [me]);
  useEffect(() => { if (status === 'ready' && !me) go(`/${path.startsWith('/j/') && !known.current ? 'register' : 'login'}?next=${encodeURIComponent(path)}`, { replace: true }); }, [status, me, path]);
  if (status === 'offline') return <Notice title={t('net.offlineTitle')} text={t('title.offline')} action={t('ui.retry')} run={() => void refresh()} />;
  if (!me) return <Page title="Angle Mort"><Sheet className="form"><Spinner label={t('ui.loading')} /></Sheet></Page>;
  return children;
}

function Screen() {
  const path = usePath(), { t } = useI18n();
  const code = lobbyCode(path);
  if (code) return <Members><Session key={code} code={code} /></Members>;
  switch (path.replace(/\/$/, '') || '/') {
    case '/': return <Title />;
    case '/login': return <Login />;
    case '/register': return <Register />;
    case '/verify': return <Verify />;
    case '/forgot': return <Forgot />;
    case '/reset': return <Reset />;
    case '/play': return <Members><Play /></Members>;
    case '/coop': return <Members><CoopHub /></Members>;
    case '/history': return <Members><HistoryPage /></Members>;
    case '/collection': return <CollectionPage />;
    case '/settings': return <SettingsPage />;
    case '/help': return <HelpPage />;
    case '/privacy': return <LegalPage doc="privacy" />;
    case '/terms': return <LegalPage doc="terms" />;
    case '/legal': return <LegalPage doc="legal" />;
    default: return <Notice title={t('ui.notFound')} text={t('ui.notFoundText')} action={t('ui.home')} run={() => go('/')} />;
  }
}

/** Messages. Dans la couche supérieure du navigateur, pour rester lisibles par-dessus une fenêtre ouverte. */
function Toasts() {
  const list = useToasts((s) => s.list), box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (list.length) el.showPopover(); // remontré : il repasse au-dessus de la dernière fenêtre
  }, [list]);
  return <>
    <div ref={box} popover="manual" className="toasts" aria-hidden="true">{list.map((x) => <p key={x.id} className={`toast sheet toast-${x.tone}`}>{x.text}</p>)}</div>
    <p className="sr" role="status" aria-live="polite">{list.at(-1)?.text}</p>
  </>;
}

/** Réglages appliqués à la page entière, sons déverrouillés, infobulles et messages. */
export function Chrome({ children }: { children: ReactNode }) {
  const { lang } = useI18n(), { reduceMotion, textSize } = useSettings(), manifest = useManifest();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { document.documentElement.dataset.text = textSize; }, [textSize]);
  useEffect(() => {
    const q = matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (): void => { document.documentElement.dataset.motion = (reduceMotion ?? q.matches) ? 'off' : 'on'; };
    apply();
    q.addEventListener('change', apply);
    return () => q.removeEventListener('change', apply);
  }, [reduceMotion]);
  useEffect(() => {
    const wake = (): void => unlockAudio();
    // Au doigt, les navigateurs ne comptent comme geste que la fin du toucher, pas « pointerdown ».
    const gestures = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;
    for (const g of gestures) addEventListener(g, wake);
    return () => { for (const g of gestures) removeEventListener(g, wake); };
  }, []);
  // Une nouvelle liste d'images redessine tout : les composants d'art sont mémorisés.
  const key = useMemo(() => Object.keys(manifest.images).length, [manifest]);
  return <><ArtDefs /><div key={key}>{children}</div><TipLayer /><Toasts /></>;
}

export function App() {
  const refresh = useSession((s) => s.refresh);
  useEffect(() => { void refresh(); }, [refresh]);
  return <Chrome><Screen /></Chrome>;
}
