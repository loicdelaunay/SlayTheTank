/**
 * Mode démo, en développement seulement : le vrai moteur tourne dans le navigateur, sans serveur.
 * ?demo=combat|elite|boss|map|shop|rest|event|treasure|reward|victory|defeat|lobby|gallery|cards & tank= & players=1..4 & act=1..3 & seed= & enc=
 * & potions=id,id & cards=id,id (posées en main) & tuto (bulles du premier combat)
 */
import { useEffect, useState } from 'react';
import { applyAction, createRun, legalActions, TANKS, viewFor, type Action, type GameEvent, type Phase, type RunState, type TankId } from '@angle-mort/engine';
import type { ClientMsg, HistoryRun, LobbyState } from '@angle-mort/server/protocol';
import { Chrome, RunScreen } from '../App.tsx';
import { LobbyRoom } from '../screens/Coop.tsx';
import { attach, receive, setTransport, useGame } from '../store/game.ts';
import { useSession } from '../store/session.ts';
import { toast } from '../store/toast.ts';
import { CardSheet, Gallery } from './Gallery.tsx';

const q = new URLSearchParams(location.search);
const NAMES = ['Loupiote', 'Vis-sans-fin', 'Colle-Tout', 'Apprêt'];
const ORDER: TankId[] = ['casemate', 'billard', 'rempart', 'demonteur'];
const YOU = 'u0';

function setup(kind: string): RunState {
  const first = (q.get('tank') ?? 'casemate') as TankId, n = Math.min(4, Math.max(1, Number(q.get('players') ?? 1)));
  const tanks = [first, ...ORDER.filter((x) => x !== first)].slice(0, n), seed = q.get('seed') ?? 'demo';
  const make = (sd: string): RunState => createRun({ seed: sd, difficulty: Number(q.get('diff') ?? 0), players: tanks.map((tank, i) => ({ id: `u${i}`, name: NAMES[i]!, tank })) }).state;
  let s = make(seed);
  if (kind === 'map' || kind === 'lobby') return s;
  const want: Phase = (['combat', 'elite', 'boss'].includes(kind) ? 'combat' : kind) as Phase, act = Number(q.get('act') ?? 1);
  // On avance avec un joueur automatique invulnérable jusqu'à la salle voulue.
  for (let g = 0; g < 9000; g++) {
    const hit = s.phase === want && s.act >= act && (kind === 'elite' || kind === 'boss' ? s.combat?.kind === kind : true) && (kind !== 'combat' || s.floor >= Number(q.get('floor') ?? 1)) && (!q.get('enc') || s.combat?.encounter === q.get('enc'));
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
    if (q.has('full')) for (const u of [...c.enemies, ...c.players.map((p) => p.unit)]) { u.plating = 12; u.statuses = { puissance: 2, fissure: 1, incendie: 3, visee: 4, dechenille: 1 }; }
    (q.get('cards')?.split(',') ?? []).forEach((id, i) => { const h = c.players[0]!.hand[i]; if (h) Object.assign(h, { id, up: q.has('painted') }); });
    for (const p of c.players) for (let i = p.hand.length; i < Number(q.get('hand') ?? 0); i++) { const d = p.draw.pop(); if (d) p.hand.push(d); }
  }
  return s;
}

function lobbyOf(s: RunState, status: LobbyState['status']): LobbyState {
  const players = s.players.map((p, i) => ({ id: p.id, name: p.name, tank: p.tank, ready: i > 0 && i < 3, connected: !(q.has('away') && i === 1), awayMs: q.has('away') && i === 1 ? 64_000 : 0, host: i === 0 }));
  return { code: 'K7PQ4N', visibility: 'private', difficulty: s.difficulty, maxPlayers: Math.max(2, players.length), status, players };
}

export function Demo() {
  const kind = q.get('demo') || 'combat';
  const [boot, setBoot] = useState(false);
  const lobby = useGame((s) => s.lobby);
  useEffect(() => {
    if (kind === 'gallery' || kind === 'cards') { setBoot(true); return; }
    let state = setup(kind), rev = 1;
    useSession.setState({ status: 'ready', me: { id: YOU, email: 'demo@exemple.fr', emailVerified: true, name: NAMES[0]!, lang: 'fr', unlocked: q.has('tuto') ? { casemate: 0, billard: 0, rempart: 0, demonteur: 0 } : { casemate: 4, billard: 1, rempart: 0, demonteur: 2 }, lobby: null } });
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
        else if (m.m !== 'hover' && m.m !== 'ping') toast(JSON.stringify(m));
        return true;
      },
      close: () => undefined,
    });
    useGame.setState({ socket: 'open' });
    attach('K7PQ4N');
    if (kind === 'victory' || kind === 'defeat') {
      const p = state.players[0]!, run: HistoryRun = { id: 'x', endedAt: new Date().toISOString(), won: kind === 'victory', abandoned: false, difficulty: 0, act: state.act, floor: state.floor, durationSec: 3725, tank: p.tank, players: state.players.map(({ name, tank }) => ({ name, tank })), deck: p.deck.map(({ id, up }) => ({ id, up })), relics: p.relics.map((r) => r.id), stats: { ...p.stats, dmgDealt: 2481, bestHit: 64, pierces: 173, ricochets: 88 } };
      receive({ m: 'result', run, ...(kind === 'victory' && { unlocked: 5 }) });
    }
    if (q.has('hover')) receive({ m: 'hover', from: 'u1', card: state.players[1]?.deck[0]?.uid ?? null, target: 'e:1' });
    Object.assign(window, { am: { state: () => state, step, TANKS, useGame } });
    setBoot(true);
    return () => clearInterval(bots);
  }, [kind]);
  if (!boot) return null;
  if (kind === 'gallery') return <Gallery />;
  if (kind === 'cards') return <Chrome><CardSheet cw={Number(q.get('cw') ?? 150)} /></Chrome>;
  return <Chrome>{kind === 'lobby' && lobby ? <LobbyRoom lobby={lobby} /> : <RunScreen />}</Chrome>;
}
