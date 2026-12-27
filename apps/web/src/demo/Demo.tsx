/**
 * Mode démo, en développement seulement : le vrai moteur tourne dans le navigateur, sans serveur.
 * ?demo=combat|elite|boss|map|shop|rest|event|treasure|reward|victory|defeat|abandon|lobby|garage|collection|gallery|cards & tank= & players=1..4 & act=1..3 & seed= & enc=
 * & canon (butin de boss, avec le choix du canon)
 * & potions=id,id & cards=id,id (posées en main) & tuto (bulles du premier combat) & lang=fr|en
 * Progression : xp=640 (le tank choisi, avant la partie) ou xp=casemate:640,billard:90 & open=0..10 (paliers ouverts) & best= & diff= (palier joué)
 * & floors=, elites=, bosses= (fin de partie) & guest (salon vu par un invité) & atelier (ouvre l'atelier)
 */
import { useEffect, useState } from 'react';
import { applyAction, CARDS, createRun, ENEMIES, legalActions, levelForXp, lockedIds, MAX_DIFFICULTY, POTIONS, RELICS, TANK_IDS, TANKS, unlocksBetween, viewFor, xpForRun, type Action, type GameEvent, type Phase, type RunState, type TankId } from '@angle-mort/engine';
import type { ClientMsg, HistoryRun, LobbyState, Me, RunProgress } from '@angle-mort/server/protocol';
import { Chrome, RunScreen } from '../App.tsx';
import { api } from '../net/api.ts';
import { CollectionPage } from '../screens/Archive.tsx';
import { LobbyRoom } from '../screens/Coop.tsx';
import { Play } from '../screens/Garage.tsx';
import { Title } from '../screens/Title.tsx';
import { attach, receive, setTransport, useGame } from '../store/game.ts';
import { useSession } from '../store/session.ts';
import { useSettings } from '../store/settings.ts';
import { toast } from '../store/toast.ts';
import { Workshop } from '../ui/Workshop.tsx';
import { CardSheet, Gallery } from './Gallery.tsx';

const q = new URLSearchParams(location.search);
const NAMES = ['Loupiote', 'Vis-sans-fin', 'Colle-Tout', 'Apprêt'];
const ORDER = TANK_IDS;
const YOU = 'u0';
const num = (k: string, d: number): number => Number(q.get(k) ?? d);
const TANK = (q.get('tank') ?? 'casemate') as TankId;

/** Compte de démonstration : expérience et paliers ouverts viennent de l'adresse. */
function account(): Me {
  const zero = { casemate: 0, billard: 0, rempart: 0, demonteur: 0 }, given = q.get('xp');
  const xp: Me['xp'] = given === null ? { casemate: 1180, billard: 340, rempart: 40, demonteur: 4700 } : /^\d+$/.test(given) ? { ...zero, [TANK]: Number(given) } : { ...zero, ...Object.fromEntries(given.split(',').map((x) => { const [k = '', v] = x.split(':'); return [k, Number(v)]; })) };
  const unlocked: Me['unlocked'] = q.has('tuto') ? zero : { casemate: 4, billard: 1, rempart: 0, demonteur: 10, ...(q.has('open') && { [TANK]: num('open', 0) }) };
  const best = Object.fromEntries(ORDER.map((id) => [id, unlocked[id] - 1])) as Me['best'];
  if (q.has('best')) best[TANK] = num('best', -1);
  return { id: YOU, email: 'demo@exemple.fr', emailVerified: true, name: NAMES[0]!, lang: q.get('lang') === 'en' ? 'en' : 'fr', unlocked, best, xp, lobby: null };
}
/** Sans serveur, les pages du compte lisent ces réponses. Un élément sur trois n'a jamais été croisé. */
function fakeApi(me: Me): void {
  const locked = new Set(lockedIds(me.xp)), met = (o: object): string[] => Object.keys(o).filter((id, i) => !locked.has(id) && i % 3 !== 0);
  const stats = { runs: 9, wins: 3, best: -1 };
  Object.assign(api, { me: async () => ({ me: useSession.getState().me }), collection: async () => ({ cards: met(CARDS), relics: met(RELICS), potions: met(POTIONS), enemies: met(ENEMIES), tanks: { casemate: stats, billard: stats, rempart: stats, demonteur: stats } }) } satisfies Partial<typeof api>);
}
/** Ce que le serveur annoncerait à la fin de cette partie. */
function progressFor(me: Me, run: HistoryRun): RunProgress {
  const xpBefore = me.xp[run.tank], xpAfter = xpBefore + xpForRun({ floors: (run.act - 1) * 16 + run.floor, elites: run.stats.elites, bosses: run.stats.bosses, won: run.won, difficulty: run.difficulty });
  const steps = unlocksBetween(run.tank, xpBefore, xpAfter);
  return { tank: run.tank, xpBefore, xpAfter, levelBefore: levelForXp(xpBefore), levelAfter: levelForXp(xpAfter), cards: steps.flatMap((s) => s.cards), relics: steps.flatMap((s) => s.relics) };
}

function setup(kind: string): RunState {
  const first = TANK, n = Math.min(4, Math.max(1, Number(q.get('players') ?? 1)));
  const tanks = [first, ...ORDER.filter((x) => x !== first)].slice(0, n), seed = q.get('seed') ?? 'demo';
  const make = (sd: string): RunState => createRun({ seed: sd, difficulty: num('diff', 0), players: tanks.map((tank, i) => ({ id: `u${i}`, name: NAMES[i]!, tank })) }).state;
  let s = make(seed);
  // Carte en cours d'acte : `avance` étages déjà parcourus, sans jouer les combats.
  if (kind === 'map') {
    const act = num('act', 1) as 1 | 2 | 3;
    for (let g = 0; s.map.act !== act && g < 400; g++) s = make(`${seed}-${g}`), s = act === 1 ? s : { ...s, act, map: { ...s.map, act } };
    for (let i = 0; i < num('avance', 0); i++) { const from = s.map.nodes.find((n) => n.id === s.nodeId), id = from ? from.next[i % from.next.length] : s.map.nodes[0]!.id; if (id) { s.nodeId = id; s.visited = [...s.visited, id]; s.floor = i + 1; } }
    return s;
  }
  if (kind === 'lobby' || kind === 'abandon') return s;
  const want: Phase = (['combat', 'elite', 'boss'].includes(kind) ? 'combat' : kind) as Phase, act = Number(q.get('act') ?? 1);
  // On avance avec un joueur automatique invulnérable jusqu'à la salle voulue.
  for (let g = 0; g < 9000; g++) {
    const hit = s.phase === want && s.act >= act && (kind === 'elite' || kind === 'boss' ? s.combat?.kind === kind : true) && (kind !== 'combat' || s.floor >= Number(q.get('floor') ?? 1)) && (!q.get('enc') || s.combat?.encounter === q.get('enc')) && (!q.has('canon') || !!s.players[0]?.rewards?.some((r) => r.kind === 'gun'));
    if (hit) break;
    if (s.phase === 'victory' || s.phase === 'defeat') { s = make(`${seed}${g}`); continue; }
    for (const p of s.players) { p.hp = p.maxHp; const seat = s.combat?.players.find((c) => c.playerId === p.id); if (seat) { seat.unit.hp = seat.unit.maxHp; seat.unit.alive = true; } }
    for (const e of s.combat?.enemies ?? []) if (kind !== s.combat?.kind) e.hp = Math.min(e.hp, 6);
    let moved = false;
    for (const p of s.players) {
      const legal = legalActions(s, p.id).filter((a) => a.t !== 'tossPotion' && a.t !== 'potion' && !(a.t === 'ready' && !a.on));
      if (!legal.length) continue;
      const score = (a: Action): number => a.t === 'play' ? 3 : a.t === 'takeReward' ? 4 : a.t === 'choose' ? (a.uids.length ? 5 : 1) : a.t === 'vote' ? (s.map.nodes.find((x) => x.id === a.node)?.kind === (want === 'combat' ? kind : want) ? 9 : 2) : a.t === 'ready' ? 1 : 2;
      const best = [...legal].sort((a, b) => score(b) - score(a))[0]!;
      try { s = applyAction(s, p.id, best).state; moved = true; } catch { const alt = legal[g % legal.length]!; try { s = applyAction(s, p.id, alt).state; moved = true; } catch { /* essai suivant */ } }
      if (s.phase === want) break;
    }
    if (!moved) break;
  }
  const potions = q.get('potions')?.split(',');
  if (potions) s.players[0]!.potions = [0, 1, 2].map((i) => potions[i] ?? null);
  // foes=4 : terrain chargé, comme après des renforts ; full : altérations et Renfort sur tout le monde.
  const c = s.combat;
  if (c) {
    for (let i = 0; c.enemies.length < Number(q.get('foes') ?? 0); i++) c.enemies.push({ ...structuredClone(c.enemies[i % c.enemies.length]!), id: `e:9${i}` });
    if (q.has('turn')) c.turn = num('turn', 1);
    if (q.has('full')) for (const u of [...c.enemies, ...c.players.map((p) => p.unit)]) { u.plating = 12; u.statuses = { puissance: 2, fissure: 1, incendie: 3, visee: 4, dechenille: 1 }; }
    (q.get('cards')?.split(',') ?? []).forEach((id, i) => { const h = c.players[0]!.hand[i]; if (h) Object.assign(h, { id, up: q.has('painted') }); });
    for (const p of c.players) for (let i = p.hand.length; i < Number(q.get('hand') ?? 0); i++) { const d = p.draw.pop(); if (d) p.hand.push(d); }
  }
  return s;
}

function lobbyOf(s: RunState, status: LobbyState['status']): LobbyState {
  const host = q.has('guest') ? 1 : 0;
  const players = s.players.map((p, i) => ({ id: p.id, name: p.name, tank: p.tank, ready: i > 0 && i < 3, connected: !(q.has('away') && i === 1), awayMs: q.has('away') && i === 1 ? 64_000 : 0, host: i === host }));
  return { code: 'K7PQ4N', visibility: 'private', difficulty: s.difficulty, maxPlayers: Math.max(2, players.length), status, players };
}

export function Demo() {
  const kind = q.get('demo') || 'combat';
  const [boot, setBoot] = useState(false), [bench, setBench] = useState(q.has('atelier'));
  const lobby = useGame((s) => s.lobby);
  useEffect(() => {
    if (q.has('lang')) useSettings.getState().set({ lang: q.get('lang') === 'en' ? 'en' : 'fr' });
    const me = account();
    useSession.setState({ status: 'ready', me });
    fakeApi(me);
    if (['gallery', 'cards', 'garage', 'collection', 'title'].includes(kind)) { setBoot(true); return; }
    let state = setup(kind), rev = 1;
    const push = (events: GameEvent[], by: string, full = false): void => receive({ m: 'state', rev: full ? rev : ++rev, view: viewFor(state, YOU), events, by, ...(full && { full }) });
    const step = (id: string, a: Action): boolean => {
      try { const r = applyAction(state, id, a); state = r.state; push(r.events, id); return true; } catch (e) { if (id === YOU) receive({ m: 'reject', seq: 0, code: (e as { code?: string }).code ?? 'server-error' }); return false; }
    };
    // Les alliés de démonstration jouent au hasard, un coup toutes les 900 ms.
    const bots = setInterval(() => {
      if (q.has('still')) return;
      for (const p of state.players.filter((x) => x.id !== YOU)) {
        const legal = legalActions(state, p.id).filter((a) => a.t !== 'tossPotion' && !(a.t === 'ready' && !a.on));
        const play = legal.filter((a) => a.t === 'play'), a = play.length && Math.random() < 0.75 ? play[Math.floor(Math.random() * play.length)] : legal.at(-1);
        if (a) { step(p.id, a); return; }
      }
    }, 900);
    setTransport({
      attach: () => { receive({ m: 'lobby', lobby: lobbyOf(state, kind === 'lobby' ? 'waiting' : 'playing') }); if (kind !== 'lobby') push([], YOU, true); if (q.has('away')) receive({ m: 'awayVote', votes: [{ target: 'u1', yes: [], needed: 1 }] }); },
      send: (m: ClientMsg) => {
        if (m.m === 'act') setTimeout(() => { step(YOU, m.action); receive({ m: 'ack', seq: m.seq }); }, 60);
        else if (m.m === 'signal') setTimeout(() => { receive({ m: 'signal', from: YOU, id: m.id, ...(m.target && { target: m.target }) }); receive({ m: 'signal', from: 'u1', id: 'nice' }); }, 60);
        else if (m.m !== 'hover' && m.m !== 'cursor' && m.m !== 'ping') toast(JSON.stringify(m));
        return true;
      },
      close: () => undefined,
    });
    useGame.setState({ socket: 'open' });
    attach('K7PQ4N');
    if (kind === 'victory' || kind === 'defeat' || kind === 'abandon') {
      const p = state.players[0]!, run: HistoryRun = { id: 'x', endedAt: new Date().toISOString(), won: kind === 'victory', abandoned: kind === 'abandon', difficulty: num('diff', 0), act: q.has('floors') ? Math.ceil(num('floors', 1) / 16) : state.act, floor: q.has('floors') ? ((num('floors', 1) - 1) % 16) + 1 : state.floor, durationSec: 3725, tank: p.tank, players: state.players.map(({ name, tank }) => ({ name, tank })), deck: p.deck.map(({ id, up }) => ({ id, up })), relics: p.relics.map((r) => r.id), stats: { ...p.stats, dmgDealt: 2481, bestHit: 64, pierces: 173, ricochets: 88, elites: num('elites', p.stats.elites), bosses: num('bosses', p.stats.bosses) } };
      const progress = progressFor(me, run), tier = run.difficulty + 1;
      useSession.setState({ me: { ...me, xp: { ...me.xp, [run.tank]: progress.xpAfter } } });
      receive({ m: 'result', run, progress, ...(run.won && tier > me.unlocked[run.tank] && tier <= MAX_DIFFICULTY && { unlocked: tier }) });
    }
    // Un allié qui promène sa souris : il lit une carte, puis vise.
    const wander = q.has('cursor') ? setInterval(() => { const s = performance.now() / 1000, c = state.combat, p = c?.players[1]; if (!p) return; const aim = s % 8 > 4, foe = c.enemies.find((e) => e.alive); receive({ m: 'cursor', from: p.playerId, at: aim && foe ? { on: foe.id, x: Math.round(500 + 300 * Math.sin(s * 2)), y: 500 } : { on: p.unit.id, x: 600, y: 500, card: p.hand[0]?.uid ?? '' } }); receive({ m: 'hover', from: p.playerId, card: aim ? p.hand[0]?.uid ?? null : null, target: aim ? foe?.id ?? null : null }); }, 60) : undefined;
    if (q.has('hover')) receive({ m: 'hover', from: 'u1', card: state.players[1]?.deck[0]?.uid ?? null, target: 'e:1' });
    Object.assign(window, { am: { state: () => state, step, TANKS, useGame } });
    setBoot(true);
    return () => { clearInterval(bots); clearInterval(wander); };
  }, [kind]);
  if (!boot) return null;
  if (kind === 'gallery') return <Gallery />;
  if (kind === 'cards') return <Chrome><CardSheet cw={Number(q.get('cw') ?? 150)} /></Chrome>;
  if (kind === 'title') return <Chrome><Title /></Chrome>;
  if (kind === 'garage') return <Chrome><Play first={TANK} />{bench && <Workshop tank={TANK} xp={useSession.getState().me?.xp} onClose={() => setBench(false)} />}</Chrome>;
  if (kind === 'collection') return <Chrome><CollectionPage /></Chrome>;
  return <Chrome>{kind === 'lobby' && lobby ? <LobbyRoom lobby={lobby} /> : <RunScreen />}</Chrome>;
}
