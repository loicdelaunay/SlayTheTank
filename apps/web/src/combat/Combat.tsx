import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CARDS, cardNumbers, describeEnemyTraits, ENEMIES, KEYWORDS, OVERDRIVE, previewDamage, previewIntent, previewShot, TANKS, traitNumbers, type CardInst, type IntentPreview, type RunView, type ShotPreview } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { assetImage } from '../art/manifest.ts';
import { Scene } from '../art/scenes.tsx';
import { SIZE_SCALE, drawTank } from '../art/tank.ts';
import { TankSprite } from '../art/TankSprite.tsx';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { act, send, sendHover, skipAnimations, useGame } from '../store/game.ts';
import { toast } from '../store/toast.ts';
import { useSession } from '../store/session.ts';
import { tipsOn, useSettings } from '../store/settings.ts';
import { Btn, HpBar, Modal } from '../ui/kit.tsx';
import { hideTips, Tip } from '../ui/tip.tsx';
import { CardGrid } from '../ui/CardGrid.tsx';
import { RunBar } from '../ui/RunBar.tsx';
import { AwayBanner, AwayInCard, Bubbles, PointBar, SignalPad } from '../ui/coop.tsx';
import { PendingPanel } from '../ui/PendingPanel.tsx';
import { AllyCursors } from '../ui/AllyCursors.tsx';
import { digitOf, notForUs } from '../ui/optionKeys.tsx';
import { aimChevrons, CHEVRONS, type Pt } from './aimArrow.ts';
import { landCard, playCard, type Fate } from './cardFx.ts';
import type { Rect } from './chips.ts';
import { Coach } from './Coach.tsx';
import { hush, newGate, pressEnd } from './endgate.ts';
import { Hand, type HandApi } from './Hand.tsx';
import { layoutStage, type Slot } from './layout.ts';
import { CombatLog } from './Log.tsx';
import { enemyName, moveName } from './names.ts';
import { StanceBtn } from './StanceBtn.tsx';
import { cardTarget, mustAim, potionTarget, targetsOf, type TargetKind } from './targeting.ts';
import { threatOn } from './threat.ts';
import { Trajectory } from './Trajectory.tsx';
import { ArmorPair, flankOf, Intent, SeatMark, Statuses, Turrets, UnitView, type Seat } from './UnitView.tsx';
import { usePlayback, type PointOf } from './usePlayback.ts';
import type { SignalId } from '@angle-mort/server/protocol';

type Sel = { k: 'card'; uid: string } | { k: 'potion'; slot: number } | null;
type Pile = 'draw' | 'discard' | 'exhaust';
const PILE_KEYS: Partial<Record<string, Pile>> = { a: 'draw', s: 'discard', x: 'exhaust' };

export function Combat({ view }: { view: RunView }) {
  const i18n = useI18n(), { t, l, lang } = i18n;
  const live = useGame((s) => s.view), waiting = useGame((s) => s.waiting.length > 0), hovers = useGame((s) => s.hovers), lobby = useGame((s) => s.lobby), unitDefs = useGame((s) => s.unitDefs);
  const confirmEnd = useSettings((s) => s.confirmEnd), showCursors = useSettings((s) => s.cursors);
  const c = view.combat!;
  const you = c.players.find((p) => p.playerId === view.you) ?? c.players[0]!;
  const meRun = view.players.find((p) => p.id === view.you)!;
  const over = live?.combat === undefined || live.phase !== 'combat';
  const coop = c.players.length > 1;

  const stage = useRef<HTMLDivElement>(null), fxRoot = useRef<HTMLDivElement>(null), aimBox = useRef<SVGGElement>(null);
  const bodies = useRef(new Map<string, HTMLButtonElement>());
  const [size, setSize] = useState({ w: 1000, h: 500 });
  const [sel, setSel] = useState<Sel>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null); // cible touchée une première fois au doigt
  const [pile, setPile] = useState<Pile | null>(null);
  const [logOpen, setLog] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [away, setAway] = useState(false); // la souris a quitté la main pour viser
  const [pointing, setPointing] = useState<SignalId | null>(null); // signal qui attend qu'on désigne un tank
  const gate = useRef(newGate());
  const [settled, setSettled] = useState(false);
  useEffect(() => { let id = requestAnimationFrame(() => { id = requestAnimationFrame(() => setSettled(true)); }); return () => cancelAnimationFrame(id); }, []);

  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ── géométrie ──
  const looks = useMemo(() => {
    const m = new Map<string, ReturnType<typeof drawTank>>();
    for (const e of c.enemies) { const d = ENEMIES[e.def]; if (d) m.set(e.id, drawTank(d.look, e.def, 'x')); }
    for (const p of c.players) m.set(p.unit.id, drawTank(TANKS[p.unit.def as keyof typeof TANKS].look, p.unit.def, 'x'));
    return m;
  }, [c.enemies.map((e) => e.id).join(), c.players.length]);
  const pointOf = useCallback<PointOf>((id, at) => {
    const el = bodies.current.get(id), root = stage.current;
    if (!el || !root) return null;
    const r = el.getBoundingClientRect(), o = root.getBoundingClientRect(), art = looks.get(id);
    if (r.width === 0) return null;
    const enemy = id.startsWith('e:');
    // Image détourée : le canon touche le bord du cadre, la caisse est au milieu.
    const def = c.enemies.find((e) => e.id === id)?.def ?? c.players.find((p) => p.unit.id === id)?.unit.def, photo = !!assetImage(`${enemy ? 'enemy' : 'tank'}/${def}`);
    const f = photo ? (at === 'muzzle' ? { x: 0.95, y: 0.42 } : at === 'hit' ? { x: 0.7, y: 0.56 } : { x: 0.5, y: 0.58 }) : at === 'mid' || !art ? { x: 0.42, y: 0.6 } : at === 'muzzle' ? art.muzzle : { x: Math.min(0.68, art.hit.x), y: Math.max(0.5, art.hit.y) };
    const x = r.width < 90 && !enemy ? 0.5 : f.x;
    return { x: r.left - o.left + r.width * (enemy ? 1 - x : x), y: r.top - o.top + r.height * f.y };
  }, [looks, c]);
  /** Plaques, intentions, altérations et alliés, dans le repère du terrain. */
  const plates = useCallback((): Rect[] => {
    const root = stage.current, o = root?.getBoundingClientRect();
    return !root || !o ? [] : [...root.querySelectorAll('.plate, .intent, .ally, .status, .threat, .partsn, .stance-btn')].map((el) => { const r = el.getBoundingClientRect(); return { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }; });
  }, []);
  const bodyOf = useCallback((id: string) => bodies.current.get(id)?.querySelector('.tank') ?? null, []);
  const { disp, banner, busy, foe } = usePlayback(view, fxRoot, pointOf, bodyOf, i18n);

  const others = c.players.filter((p) => p.playerId !== you.playerId);
  const foes = c.enemies.filter((e) => disp[e.id]?.alive ?? false);
  const place = useMemo(() => layoutStage(size.w, size.h, SIZE_SCALE[TANKS[you.unit.def as keyof typeof TANKS].look.size], others.length, foes.map((e) => SIZE_SCALE[ENEMIES[e.def]?.look.size ?? 'm']), foes.length > 0 && foes.every((e) => !!assetImage(`enemy/${e.def}`))),
    [size, you.unit.def, others.length, foes.map((e) => e.def).join()]);
  const seats: Seat[] = c.players.map((p, index) => ({ id: p.playerId, index, name: view.players.find((x) => x.id === p.playerId)?.name ?? '' }));
  const seatOf = (id: string): Seat | undefined => seats.find((s) => s.id === id);

  // ── règles de jeu locales : seulement pour l'interface, le serveur tranche ──
  const pending = meRun.pending;
  // Le nouveau tour n'est pas encore annoncé à l'écran : sa main attend, on regarde d'abord les ennemis agir.
  const starting = useGame((s) => s.queue.some((b) => b.events.some((e) => e.e === 'turnStart' && e.side === 'players' && e.turn === c.turn)));
  const announcing = starting && !(banner?.side === 'players' && banner.turn >= c.turn);
  const watching = busy && (announcing || over), foesActing = watching && (banner?.side === 'enemies' || (live?.phase === 'defeat' && banner?.side !== 'lost'));
  // Le geste compte tout de suite : la carte est partie et son Énergie dépensée avant que le serveur ait répondu.
  const [sent, setSent] = useState<{ uid: string; cost: number } | null>(null), queued = useRef<(() => void) | null>(null);
  const spent = sent && you.hand.some((h) => h.uid === sent.uid) ? sent : null, energy = you.energy - (spent?.cost ?? 0);
  /** Rien à jouer pour l'instant. La simple attente du serveur n'en fait pas partie : la main ne doit pas griser à chaque carte. */
  const barred = over || announcing || you.ready || !!pending || !you.unit.alive || c.side !== 'players', locked = barred || waiting;
  const costOf = (card: CardInst): number | 'X' | 'unplayable' => cardNumbers(view, view.you, card).cost.now;
  const playable = useCallback((card: CardInst): boolean => { const cost = costOf(card); return cost !== 'unplayable' && (cost === 'X' || cost <= energy); }, [view, energy]);
  const targetKind = (s: Sel): TargetKind => (!s ? 'none' : s.k === 'potion' ? potionTarget(meRun.potions[s.slot]) : cardTarget(you.hand.find((h) => h.uid === s.uid)));
  const livingAllies = others.filter((p) => p.unit.alive);
  const targetsFor = (s: Sel): string[] => targetsOf(targetKind(s), c, you);
  const needsTarget = useCallback((card: CardInst): boolean => {
    const k = cardTarget(card);
    return k === 'enemy' || (k === 'ally' && livingAllies.length > 0);
  }, [livingAllies.length]);

  const legal = sel ? targetsFor(sel) : [];
  const sole = legal.length === 1 ? legal[0]! : null;
  const target = hot && legal.includes(hot) ? hot : sole;

  useEffect(() => { if (sel?.k === 'card' && !you.hand.some((h) => h.uid === sel.uid)) { setSel(null); setHot(null); setArmed(null); } }, [you.hand, sel]);
  useEffect(() => { gate.current.askedAt = null; setAskEnd(false); }, [c.turn, you.energy, you.hand.length]);
  useEffect(() => { sendHover(sel?.k === 'card' ? sel.uid : null, sel ? target : null); }, [sel, target]);

  const you0 = useRef(you);
  you0.current = you;
  // Réponse reçue : soit la carte a vraiment quitté la main, soit elle y revient. Le geste mis de côté part alors.
  useEffect(() => {
    if (waiting) return;
    if (sent && !over) { landCard(sent.uid); setSent(null); } // après le coup gagnant, la vue affichée tient encore la carte : on la laisse partie
    const next = queued.current;
    queued.current = null;
    next?.();
  }, [waiting]);

  const clear = (): void => { setSel(null); setHot(null); setArmed(null); setPointing(null); };
  /** « Utiliser » a déjà confirmé : sans cible à choisir, le ravitaillement part tout de suite. */
  const usePotion = (slot: number): void => {
    hideTips(); clear();
    const s: Sel = { k: 'potion', slot }, ids = targetsFor(s);
    if (mustAim(targetKind(s), ids)) setSel(s); else fire(s, ids[0] ?? null);
  };
  const fateOf = useCallback((uid: string): Fate => {
    const def = CARDS[you0.current.hand.find((h) => h.uid === uid)?.id ?? ''];
    return def?.type === 'system' ? 'power' : def?.exhaust || you0.current.exhaust.some((h) => h.uid === uid) ? 'exhaust' : 'discard';
  }, []);
  const fire = (s: Sel, to: string | null): void => {
    if (!s) return;
    if (over) return;
    // Un geste fait pendant l'attente part dès la réponse, si sa cible est encore là.
    if (waiting) { queued.current = () => { const ok = game.current.targetsFor(s); if (!to || ok.includes(to)) game.current.fire(s, to); }; clear(); return; }
    if (s.k === 'card') {
      const card = you.hand.find((h) => h.uid === s.uid);
      if (!card) return;
      if (you.ready) { toast(t('combat.undoReady')); return; }
      if (locked) return;
      if (!playable(card)) { sfx('error'); toast(t(costOf(card) === 'unplayable' ? 'err.unplayable' : 'err.no-energy'), 'bad'); return; }
      const need = targetsFor(s);
      if (need.length && !to && need.length > 1) return;
      const goal = need.length ? to ?? need[0]! : null, cost = costOf(card);
      if (!act({ t: 'play', card: s.uid, ...(goal && { target: goal }) })) return;
      sfx('card');
      const spot = bodies.current.get(goal ?? you.unit.id)?.getBoundingClientRect();
      playCard(s.uid, fateOf(s.uid), spot ? { x: spot.left + spot.width / 2, y: spot.top + spot.height / 2 } : null);
      setSent({ uid: s.uid, cost: cost === 'X' ? you.energy : Number(cost) || 0 });
    } else {
      if (locked) return;
      const need = targetsFor(s);
      if (need.length > 1 && !to) return;
      sfx('energy');
      act({ t: 'potion', slot: s.slot, ...(need.length && { target: to ?? need[0]! }) });
    }
    clear();
  };

  // ── flèche de visée ──
  const mouse = useRef<Pt | null>(null), leaned = useRef<HTMLElement | null>(null);
  /** De la carte (ou du ravitaillement) choisie jusqu'au point visé, en coordonnées d'écran. `null` : rangée. */
  const drawAim = useCallback((uid: string | null, to: Pt | null, lockedOn: string | null): void => {
    const g = aimBox.current, o = stage.current?.getBoundingClientRect();
    // La carte choisie penche vers ce qu'elle vise.
    if (leaned.current && leaned.current.dataset.card !== uid) { leaned.current.style.rotate = ''; leaned.current = null; }
    if (!g || !o) return;
    const from = (uid ? document.querySelector(`[data-card="${CSS.escape(uid)}"]`) : document.querySelector('.potion.on'))?.getBoundingClientRect();
    const body = lockedOn ? bodies.current.get(lockedOn)?.getBoundingClientRect() : undefined;
    const end = body ? { x: body.left + body.width / 2, y: body.top + body.height * 0.55 } : to;
    g.style.display = from && end ? '' : 'none';
    if (!from || !end) return;
    g.classList.toggle('on', !!body);
    const card = uid ? document.querySelector<HTMLElement>(`[data-card="${CSS.escape(uid)}"]`) : null;
    if (card) { leaned.current = card; card.style.rotate = `${Math.max(-9, Math.min(9, (end.x - from.left - from.width / 2) / 55)).toFixed(1)}deg`; }
    const start = { x: from.left + from.width / 2 - o.left, y: (uid ? from.top + 14 : from.bottom) - o.top };
    aimChevrons(start, { x: end.x - o.left, y: end.y - o.top }).forEach((k, i) => g.children[i]?.setAttribute('transform', `translate(${k.x.toFixed(1)} ${k.y.toFixed(1)}) rotate(${k.turn.toFixed(1)}) scale(${k.scale.toFixed(2)})`));
  }, []);

  // ── glisser-déposer ──
  const unitAt = (x: number, y: number, ids: string[]): string | null => {
    let best: string | null = null, dist = 1e9;
    for (const id of ids) {
      const r = bodies.current.get(id)?.getBoundingClientRect();
      if (!r) continue;
      const pad = 26, dx = Math.max(r.left - pad - x, 0, x - r.right - pad), dy = Math.max(r.top - 70 - y, 0, y - r.bottom - 40);
      if (dx || dy) continue;
      const d = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
      if (d < dist) { dist = d; best = id; }
    }
    return best;
  };
  const deny = (uid: string): void => {
    const card = you.hand.find((h) => h.uid === uid);
    sfx('error');
    if (you.ready) toast(t('combat.undoReady'));
    else if (card && !locked) toast(t(costOf(card) === 'unplayable' ? 'err.unplayable' : 'err.no-energy'), 'bad');
  };
  const game = useRef({ fire, unitAt, targetsFor, playable, needsTarget, deny });
  game.current = { fire, unitAt, targetsFor, playable, needsTarget, deny };
  const handApi = useMemo<HandApi>(() => ({
    select: (uid) => { hideTips(); setPointing(null); setArmed(null); setHot(null); setSel(uid ? { k: 'card', uid } : null); if (uid) sfx('hover'); },
    drag: (uid, at) => {
      setDragging(!!at);
      const s: Sel = { k: 'card', uid }, root = stage.current;
      if (!at || !root) { drawAim(null, null, null); if (root) delete root.dataset.drop; setHot(null); return; }
      const ids = game.current.targetsFor(s), card = you0.current.hand.find((h) => h.uid === uid), aims = !!card && game.current.needsTarget(card);
      const over2 = aims ? game.current.unitAt(at.x, at.y, ids) : null;
      setHot(over2);
      if (aims) drawAim(uid, at, over2);
      else root.dataset.drop = at.y < root.getBoundingClientRect().bottom - 8 ? 'on' : 'ready';
    },
    drop: (uid, at) => {
      const s: Sel = { k: 'card', uid }, ids = game.current.targetsFor(s), root = stage.current?.getBoundingClientRect();
      const inPlay = !!root && at.y < root.bottom - 8;
      if (ids.length > 1 || (ids.length === 1 && ids[0]!.startsWith('e:'))) {
        const to = game.current.unitAt(at.x, at.y, ids) ?? (ids.length === 1 && inPlay ? ids[0]! : null);
        if (to) game.current.fire(s, to); else { setSel(null); setHot(null); }
      } else if (inPlay) game.current.fire(s, ids[0] ?? null);
      else { setSel(null); setHot(null); }
    },
    play: (uid) => game.current.fire({ k: 'card', uid }, null),
    deny: (uid) => game.current.deny(uid),
  }), []);
  // Carte ou ravitaillement choisi d'un clic ou au clavier : la flèche suit la souris, ou la cible prise avec Tab.
  const aimed = !!sel && !dragging && !over && mustAim(targetKind(sel), legal), aimUid = sel?.k === 'card' ? sel.uid : null;
  useEffect(() => {
    if (!aimed) { drawAim(null, null, null); setAway(false); return; }
    const draw = (): void => { if (mouse.current || hot) drawAim(aimUid, mouse.current, hot); };
    const move = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      mouse.current = { x: e.clientX, y: e.clientY };
      const r = stage.current?.getBoundingClientRect();
      setAway(!!r && e.clientY < r.bottom && !(e.target as Element | null)?.closest?.('.slot'));
      draw();
    };
    draw();
    const t = setTimeout(draw, 190); // la carte a fini de se lever
    addEventListener('pointermove', move);
    return () => { clearTimeout(t); removeEventListener('pointermove', move); };
  }, [aimed, aimUid, hot, away, drawAim]);
  useEffect(() => { const at = (e: PointerEvent): void => { mouse.current = e.pointerType === 'mouse' ? { x: e.clientX, y: e.clientY } : null; }; addEventListener('pointerdown', at); return () => removeEventListener('pointerdown', at); }, []);

  const toOverdrive = OVERDRIVE.fromTurn - c.turn;
  const overdrive = toOverdrive <= 0 ? t('combat.overdriveOn') : toOverdrive === 1 ? t('combat.overdriveNext') : t('combat.overdriveIn', { n: toOverdrive });

  // ── fin de tour et clavier ──
  const endTurn = useCallback((): void => {
    if (over) return;
    if (waiting) { queued.current = () => end.current(); return; }
    if (you.ready) { if (performance.now() >= gate.current.quietUntil) { sfx('click'); act({ t: 'ready', on: false }); } return; } // un double clic n'annule pas « Prêt »
    if (locked) return;
    const said = pressEnd(gate.current, performance.now(), confirmEnd && you.hand.some(playable) && energy > 0);
    setAskEnd(said === 'ask' || (said === 'wait' && gate.current.askedAt !== null));
    if (said !== 'end') return;
    clear(); sfx('ready');
    act({ t: 'ready', on: true });
  }, [over, waiting, you, locked, announcing, confirmEnd, playable]);
  const end = useRef(endTurn);
  end.current = endTurn;
  // Le bouton reste muet un court instant après l'annonce du nouveau tour.
  useEffect(() => { if (banner?.side === 'players') hush(gate.current, performance.now()); }, [banner]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const letter = e.key.toLowerCase(), view2 = PILE_KEYS[letter];
      // La touche qui a ouvert une pile la referme.
      if (document.querySelector('dialog[open]')) {
        if (notForUs(e)) return;
        if (view2 && pile === view2) setPile(null); else if (letter === 'l' && logOpen) setLog(false);
        return;
      }
      // Touche tenue : la répétition automatique ne joue rien et ne finit aucun tour.
      const steps = e.key === 'Tab' || e.key.startsWith('Arrow');
      if (e.repeat && !steps) { if (e.key === 'Enter' || e.key === ' ') e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
      const digit = digitOf(e);
      if (digit !== null) {
        const card = you.hand[digit - 1];
        if (card) { e.preventDefault(); handApi.select(sel?.k === 'card' && sel.uid === card.uid ? null : card.uid); }
      } else if (sel && legal.length > 0 && (e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const i = hot ? legal.indexOf(hot) : -1, back = e.shiftKey || e.key === 'ArrowUp';
        setHot(legal[i < 0 && back ? legal.length - 1 : (i + (back ? -1 : 1) + legal.length) % legal.length] ?? null);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!you.hand.length) return;
        e.preventDefault();
        const n = you.hand.length, i = sel?.k === 'card' ? you.hand.findIndex((h) => h.uid === sel.uid) : -1, right = e.key === 'ArrowRight';
        handApi.select(you.hand[i < 0 ? (right ? 0 : n - 1) : (i + (right ? 1 : -1) + n) % n]!.uid);
      } else if (view2) { e.preventDefault(); if (view2 !== 'exhaust' || you.exhaust.length) { sfx('click'); hideTips(); setPile(view2); } }
      else if (letter === 'l') { sfx('click'); setLog(true); }
      else if (letter === 'p') {
        // Ravitaillement suivant : Entrée l'utilise.
        const full = meRun.potions.flatMap((id, i) => (id ? [i] : [])), at = sel?.k === 'potion' ? full.indexOf(sel.slot) : -1;
        if (!full.length || locked) return;
        sfx('click'); clear(); if (at + 1 < full.length) setSel({ k: 'potion', slot: full[at + 1]! });
      } else if (letter === 'f' && meRun.tank === 'rempart') { if (!locked && !you.stanceUsed) { sfx('click'); act({ t: 'stance', is: you.stance === 'face' ? 'mobile' : 'face' }); } }
      else if (e.key === 'Enter' && sel) { e.preventDefault(); fire(sel, target); }
      else if (e.key === 'Escape') { clear(); gate.current.askedAt = null; setAskEnd(false); }
      else if (letter === 'e') { e.preventDefault(); endTurn(); }
      else if (e.key === ' ' && busy && e.target === document.body) { e.preventDefault(); skipAnimations(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  // ── prévision ──
  const preview = useMemo<ShotPreview | null>(() => {
    if (!sel || over || c.side !== 'players') return null;
    const src = sel.k === 'card' ? sel.uid : { potion: sel.slot };
    try { return previewShot(view, view.you, src, target ?? undefined); } catch { return null; }
  }, [sel, target, view, over]);
  /** PV restants des ennemis touchés, tir ou non. */
  const after = useMemo(() => {
    if (preview) return preview.after;
    if (sel?.k !== 'card' || over || c.side !== 'players') return undefined;
    try { return previewDamage(view, view.you, sel.uid, target ?? undefined) ?? undefined; } catch { return undefined; }
  }, [preview, sel, target, view, over]);
  const intents = useMemo(() => new Map(c.enemies.filter((e) => e.alive).map((e): [string, IntentPreview] => { try { return [e.id, previewIntent(view, e.id)]; } catch { return [e.id, { kind: 'unknown', targets: e.targets, numbers: { dmg: [], pen: [], plating: [], first: [] } }]; } })), [view]);
  /** Dernière intention vue de chaque ennemi : celle qu'il exécute pendant son tour. */
  const told = useRef(new Map<string, { move: string; intent: IntentPreview }>());
  useEffect(() => { for (const e of c.enemies) { const intent = intents.get(e.id); if (intent && disp[e.id]?.move === e.move && !announcing) told.current.set(e.id, { move: e.move, intent }); } });
  const threat = useMemo(() => threatOn(intents.values(), view.you), [intents, view.you]);

  const pickUnit = (id: string, touch: boolean): void => {
    if (pointing) { signal(pointing, id); return; }
    if (!sel) return;
    if (!legal.includes(id)) { clear(); return; } // comme un clic sur le terrain
    if (touch && armed !== id && preview === null && targetKind(sel) !== 'enemy') { fire(sel, id); return; }
    if (touch && armed !== id) { setArmed(id); setHot(id); return; }
    fire(sel, id);
  };
  const signal = (id: SignalId, to: string | null): void => { sfx('signal'); send({ m: 'signal', id, ...(to && { target: to }) }); setPointing(null); };
  /** Un seul ennemi, ou une cible déjà en vue : on la désigne. Sinon on demande laquelle. */
  const pointSignal = (id: SignalId): void => {
    const only = sel && target ? target : foes.length === 1 ? foes[0]!.id : null;
    if (only) signal(id, only); else { clear(); setPointing(id); }
  };
  // ── bulles du premier combat ──
  const unlocked = useSession((s) => s.me?.unlocked), coaching = useSettings((s) => tipsOn(s.tips, unlocked));
  const worn = useGame((s) => (coaching ? s.log.findLast(({ ev }) => ev.e === 'armor' && ev.reason === 'wear' && ev.unit.startsWith('e:')) : undefined)?.ev);
  const scene = useMemo(() => {
    const at = worn?.e === 'armor' ? worn.unit : null;
    return {
      calm: !busy && !locked && !pointing && !pile && !logOpen, preview, aiming: !!sel, worn: at && c.enemies.some((e) => e.id === at && e.alive) ? at : null,
      shooter: [...intents].find(([, i]) => i.shots?.chance[view.you] !== undefined)?.[0] ?? null, plating: threat.max > 0 ? you.unit.plating : 0, ending: threat.max > 0 && (askEnd || !you.hand.some(playable)),
    };
  }, [busy, locked, pointing, pile, logOpen, preview, sel, worn, intents, view, askEnd, playable, threat.max]);
  const refs = useRef(new Map<string, (el: HTMLButtonElement | null) => void>());
  const setBody = (id: string): ((el: HTMLButtonElement | null) => void) => {
    let f = refs.current.get(id);
    if (!f) refs.current.set(id, f = (el) => { if (el) bodies.current.set(id, el); else bodies.current.delete(id); });
    return f;
  };

  const nameOf = (e: { def: string; id: string }): string => enemyName(unitDefs, e.id, l) || l(ENEMIES[e.def]?.name);
  const allyTag = (id: string): React.ReactNode => {
    const h = hovers[id], run = view.players.find((p) => p.id === id);
    if (!h?.card) return null;
    const known = run?.deck.find((d) => d.uid === h.card), foe = c.enemies.find((e) => e.id === h.target);
    return <span className="ally-think"><Icon name="cards" size="1.1em" />{known ? l(CARDS[known.id]?.name) : t('combat.aCard')}{foe && <> <Icon name="aim" size="1em" /> {nameOf(foe)}</>}</span>;
  };
  const cardName = (player: string, uid: string): string => { const known = view.players.find((p) => p.id === player)?.deck.find((d) => d.uid === uid); return known ? l(CARDS[known.id]?.name) : t('combat.aCard'); };
  const readyCount = c.players.filter((p) => p.ready || !p.unit.alive).length;
  const meDisp = disp[you.unit.id];
  const meIndex = seatOf(you.playerId)?.index ?? 0;
  // Tir au doigt : la carte reprend sa taille dès qu'une cible est désignée, et « Tirer » remplace « Fin de tour ».
  const aimedAt = armed !== null && legal.includes(armed) ? armed : null;
  const aiming = aimedAt !== null || (hot !== null && !!sel && mustAim(targetKind(sel), legal)) || ((dragging || away) && !!sel && mustAim(targetKind(sel), legal));
  const confirmTo = sel && !locked && !over ? aimedAt ?? (sel.k === 'potion' ? sole : null) : null;
  const shown = useMemo(() => (announcing || (over && (live?.phase === 'defeat' || !busy)) ? [] : spent ? you.hand.filter((h) => h.uid !== spent.uid) : you.hand), [over, busy, live?.phase, announcing, spent, you.hand]);
  // Téléphone couché : une carte agrandie se pose entre les alliés et le premier ennemi.
  const freeX = useMemo(() => (place.compact && !place.portrait && foes.length > 0 ? [Math.max(0, ...place.allies.map((a) => a.x + a.w)) + 4, place.foesLeft - 4] as const : null), [place, foes.length]);

  return (
    <div className={`combat ${settled ? 'settled' : ''} ${place.portrait ? 'portrait' : 'landscape'} ${place.compact ? 'is-compact' : ''} ${place.portrait && foes.length > 3 ? 'crowded' : ''} ${sel || pointing ? 'choosing' : ''} ${dragging ? 'dragging' : ''}`} data-act={view.act} onContextMenu={(e) => { if (sel || pointing) { e.preventDefault(); clear(); } }}>
      <Scene act={view.act} kind="combat" />
      <RunBar view={view} hp={meDisp?.hp} onPotion={locked ? undefined : usePotion} activePotion={sel?.k === 'potion' ? sel.slot : null} onLog={() => setLog(true)} />

      <div className={`stage ${foesActing && foe.unit ? 'foes-act' : ''}`} ref={stage} data-anchor="stage" data-drop-text={t('combat.dropHere')} onClick={(e) => { if (e.target !== e.currentTarget) return; if (busy && !watching) skipAnimations(); clear(); }}>
        <div className="litter" aria-hidden="true" />
        {others.map((p, i) => {
          const run = view.players.find((x) => x.id === p.playerId), d = disp[p.unit.id], slot: Slot | undefined = place.allies[i], seat = seatOf(p.playerId), net = lobby?.players.find((x) => x.id === p.playerId);
          if (!run || !d || !slot) return null;
          const can = legal.includes(p.unit.id) || (!!pointing && d.alive), away = !!net && !net.connected;
          return (
            <div key={p.playerId} data-anchor={p.unit.id} className={`ally sheet ${slot.compact ? 'ally-small' : ''} ${d.alive ? '' : 'dead'} ${can ? 'targetable' : ''} ${hot === p.unit.id ? 'hovered' : ''} ${away ? 'away' : ''}`} style={{ left: slot.x, top: slot.y, width: slot.w, height: slot.h }}>
              <button type="button" className="ally-hit" ref={setBody(p.unit.id)} tabIndex={can ? 0 : -1} aria-label={t('combat.allyAria', { name: run.name, hp: d.hp, max: d.maxHp })} onClick={(e) => pickUnit(p.unit.id, (e.nativeEvent as PointerEvent).pointerType === 'touch')} onPointerEnter={(e) => { if (e.pointerType === 'mouse' && can) setHot(p.unit.id); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null); }}>
                <TankSprite look={TANKS[p.unit.def as keyof typeof TANKS].look} asset={`tank/${p.unit.def}`} />
              </button>
              <div className="ally-info">
                <div className="ally-name"><SeatMark i={seat?.index ?? 0} /><b>{run.name}</b>{away ? <Icon name="plug" size="1.2em" title={t('coop.away')} /> : p.ready ? <span className="ally-ready"><Icon name="check" size="1em" title={t('combat.ready')} /></span> : null}</div>
                <div className="ally-row">{d.plating > 0 && <span className="plate-plating"><Icon name="plating" size="1.1em" />{d.plating}</span>}<HpBar hp={d.hp} max={d.maxHp} plating={d.plating} label={t('combat.hpOf', { name: run.name })} /><b>{d.hp}</b></div>
                <div className="ally-row ally-extra"><ArmorPair front={d.armor} flank={flankOf(d.armor, p.stance === 'face' && p.unit.def === 'rempart')} base={p.unit.baseArmor} /><span title={t('combat.handN', { n: p.hand.length })}><Icon name="cards" size="1.2em" />{p.hand.length}</span><span title={t('combat.energyN', { n: p.energy })}><Icon name="energy" size="1.1em" />{p.energy}</span></div>
                {slot.h > 90 && <Statuses statuses={d.statuses} compact room={slot.w * 0.6} />}
                {allyTag(p.playerId)}
              </div>
              {!!d.turrets?.length && <Turrets list={d.turrets} />}
              {away && place.compact && d.alive && <AwayInCard id={p.playerId} />}
            </div>
          );
        })}

        {meDisp && <UnitView id={you.unit.id} side="player" def={you.unit.def} name={coop ? meRun.name : l(TANKS[meRun.tank].name)} slot={place.me} disp={meDisp} baseArmor={you.unit.baseArmor} faceStance={you.stance === 'face' && meRun.tank === 'rempart'}
          spriteRef={setBody(you.unit.id)} targetable={(legal.includes(you.unit.id) && legal.length > 1) || !!pointing} hovered={hot === you.unit.id} onPick={(touch) => pickUnit(you.unit.id, touch)}
          seat={coop ? meIndex : undefined}
          footRoom={place.compact ? Math.max(70, (place.portrait ? size.w - 24 : place.foesLeft - place.me.x) - (threat.max > 0 ? 66 : 0) - (meRun.tank === 'rempart' ? 136 : meRun.tank === 'demonteur' ? 46 : 0)) : undefined}
          under={<div className="me-extra">
            {threat.max > 0 && !over && !announcing && <Tip className="threat" label={t('combat.threat', { n: threat.max })} body={<div className="item-info"><strong>{t('combat.threat', { n: threat.max })}</strong><p>{t('combat.threatTip')}</p><p>{t('combat.threatMean', { n: threat.mean })}</p></div>}><Icon name="dmg" size="1.2em" />{threat.max}</Tip>}
            {meRun.tank === 'demonteur' && <Tip className="partsn" label={t('combat.partsN', { n: you.parts })} body={<p>{t('combat.partsTip')}</p>}><Icon name="part" size="1.3em" /><b>{you.parts}</b></Tip>}
            {meRun.tank === 'rempart' && <StanceBtn stance={you.stance === 'face' ? 'face' : 'mobile'} disabled={locked || you.stanceUsed} used={you.stanceUsed} />}
          </div>} />}

        {foes.map((e, i) => {
          const d = disp[e.id], slot = place.enemies[i], def = ENEMIES[e.def], intent = intents.get(e.id);
          if (!d || !slot || !def) return null;
          const can = legal.includes(e.id) || !!pointing, stale = busy && (announcing || d.move !== e.move), acts = foe.unit === e.id, acted = foe.done.includes(e.id);
          // Pendant le tour ennemi, chacun garde l'intention qu'il avait annoncée, jusqu'à ce qu'il l'exécute.
          const was = told.current.get(e.id), before = stale && was?.move === d.move ? was : undefined, shownIntent = stale ? before?.intent : intent, shownMove = before?.move ?? e.move;
          return <UnitView key={e.id} id={e.id} side="enemy" def={e.def} name={nameOf(e)} slot={slot} disp={d} baseArmor={e.baseArmor} traits={describeEnemyTraits(e.def, lang, traitNumbers(view, e.id))} targetable={can} hovered={(pointing ? hot : target) === e.id} acting={acts} forecast={after?.[e.id]}
            targetLabel={t('combat.targetAria', { name: nameOf(e), hp: d.hp, armor: d.armor })} spriteRef={setBody(e.id)}
            onHover={(on) => { if (sel || pointing) setHot(on ? e.id : null); }} onPick={(touch) => pickUnit(e.id, touch)}
            aimed={coop && slot.compact && intent && !stale && !foesActing ? seats.filter((x) => intent.targets.includes(x.id)) : undefined}
            intent={acts ? <div className="intent intent-now"><b>{moveName(e.def, foe.move, l)}</b></div> : shownIntent && !acted ? <Intent intent={shownIntent} moveId={shownMove} def={def} you={view.you} seats={seats} compact={slot.compact} /> : undefined}
            tag={c.players.some((p) => p.playerId !== view.you && e.touchedBy.includes(p.playerId)) && coop && !you.crossfired.includes(e.id) && c.side === 'players' ? <Tip className="cross-tag" label={t('traj.crossfire')} body={<p>{t('combat.crossTip')}</p>}><Icon name="crossfire" size="1.4em" /></Tip> : undefined} />;
        })}

        <svg className="aim" width={size.w} height={size.h} aria-hidden="true"><g ref={aimBox} style={{ display: 'none' }}>{Array.from({ length: CHEVRONS }, (_, i) => <path key={i} d={i === CHEVRONS - 1 ? 'M0 -11L13 8L0 3L-13 8Z' : 'M0 -7L10 5L6 9L0 2L-6 9L-10 5Z'} />)}</g></svg>
        {preview && <Trajectory preview={preview} shooter={you.unit.id} pointOf={pointOf} plates={plates} width={size.w} height={size.h} compact={place.compact} />}
        <div className="fx-root" ref={fxRoot} aria-hidden="true" />
        {banner && <div key={banner.key} className={`turn-banner turn-${banner.side}`} aria-hidden="true"><span>{banner.side === 'lost' ? t(coop ? 'combat.lostTeam' : 'combat.lost') : banner.side === 'players' ? t('combat.turnN', { n: banner.turn }) : t('combat.enemyTurn')}</span></div>}
        {coaching && !over && <Coach scene={scene} player={view.you} nameOf={(id) => enemyName(unitDefs, id, l)} threat={threat.max} stage={stage.current} plates={plates} />}
        <Bubbles seats={seats} pointOf={pointOf} nameOf={(id) => enemyName(unitDefs, id, l) || seats.find((x) => `p:${x.id}` === id)?.name || ''} />
      </div>

      <div className="deckbar">
        <div className="energy" role="status" aria-label={t('combat.energyAria', { n: energy })}>
          <EnergyPots n={energy} max={TANKS[meRun.tank].energy} />
          <div className="sheet energy-n"><b className="wide pop" key={energy}>{energy}</b><span>{t('combat.energy')}</span></div>
        </div>
        <button type="button" className="pile pile-draw" onClick={() => { sfx('click'); setPile('draw'); }} title={`${t('combat.draw')} (A)`} aria-keyshortcuts="A" aria-label={t('combat.drawAria', { n: you.draw.length })}><DrawPile /><span className="sheet pile-n"><i>{t('combat.draw')}</i><b className="wide">{you.draw.length}</b></span></button>
        <Hand view={view} hand={shown} fateOf={fateOf} selected={sel?.k === 'card' ? sel.uid : null} needsTarget={needsTarget} playable={playable} locked={barred && !over} targetId={target} api={handApi} compact={place.compact} portrait={place.portrait} aiming={aiming} freeX={freeX} dragging={dragging} />
        {pointing && <PointBar id={pointing} onSkip={() => signal(pointing, null)} onCancel={() => setPointing(null)} />}
        {!you.unit.alive && !over && !watching && <p className="down-note sheet" role="status">{t('combat.down')}</p>}
        {watching && !shown.length && <button type="button" className="skip skip-turn" onClick={skipAnimations}>{t(place.compact ? 'combat.skipShort' : 'combat.skip')}</button>}
        <div className="end">
          {!over && c.turn >= OVERDRIVE.fromTurn - 2 && <Tip className="overdrive-note sheet" label={overdrive} body={<p>{l(KEYWORDS.surregime!.text)}</p>}>{overdrive}</Tip>}
          {coop && <SignalPad onPoint={over ? undefined : pointSignal} />}
          {confirmTo && sel ? <Btn key="shoot" kind="arrow" className="end-btn confirm-shot" onClick={() => { fire(sel, confirmTo); hush(gate.current, performance.now()); }}>
            {preview?.segments[0] ? t('combat.fireAt', { n: preview.segments[0].chance }) : t(sel.k === 'potion' ? 'run.usePotion' : 'combat.play')}
          </Btn> : <Btn key="end" kind="arrow" className={`end-btn ${you.ready && you.unit.alive ? 'is-ready' : ''} ${!locked && !shown.some(playable) ? 'nudge' : ''}`} disabled={over || !you.unit.alive || (!you.ready && barred)} onClick={endTurn} aria-keyshortcuts="E">
            {foesActing ? t('combat.enemyTurn') : over && (!busy || live?.phase === 'defeat') ? t('combat.over') : !you.unit.alive ? t('combat.downShort') : you.ready ? t('combat.cancelReady') : askEnd ? t('combat.sureEnd', { n: energy }) : coop ? t('combat.readyBtn') : t('combat.end')}
          </Btn>}
          {coop && <small className="ready-n">{t('combat.readyN', { n: readyCount, max: c.players.length })}</small>}
        </div>
        <div className="pile-group">
          {you.exhaust.length > 0 && <button type="button" className="exhaust-btn sheet" onClick={() => setPile('exhaust')} aria-keyshortcuts="X" aria-label={t('combat.exhaustAria', { n: you.exhaust.length })}><Icon name="exhaust" size={22} /><b>{you.exhaust.length}</b></button>}
          <button type="button" className="pile pile-discard" onClick={() => { sfx('click'); setPile('discard'); }} title={`${t('combat.discard')} (S)`} aria-keyshortcuts="S" aria-label={t('combat.discardAria', { n: you.discard.length })}><DiscardBox /><span className="sheet pile-n"><i>{t('combat.discard')}</i><b className="wide">{you.discard.length}</b></span></button>
        </div>
      </div>

      <div className="flights" aria-hidden="true" />
      {busy && !(watching && !shown.length) && !place.compact && <button type="button" className="skip" onClick={skipAnimations}>{t('combat.skip')}</button>}
      {coop && showCursors && <AllyCursors seats={seats} you={view.you} cardName={cardName} />}
      {coop && !place.compact && <AwayBanner />}
      {pending && !busy && !over && <PendingPanel key={pending.id} pending={pending} />}
      {pile && <Modal wide title={t(`combat.${pile}Title`, { n: you[pile].length })} onClose={() => setPile(null)}>{pile === 'draw' && <p className="note">{t('combat.drawNote')}</p>}{you[pile].length ? <CardGrid cards={you[pile]} /> : <p>{t('combat.pileEmpty')}</p>}</Modal>}
      {logOpen && <CombatLog view={view} onClose={() => setLog(false)} />}
      <p className="sr" role="status" aria-live="polite">{c.side === 'players' ? t('combat.turnN', { n: c.turn }) : t('combat.enemyTurn')}</p>
    </div>
  );
}

function EnergyPots({ n, max }: { n: number; max: number }) {
  const total = Math.max(n, max), show = Math.min(total, 5);
  return (
    <svg className="pots" viewBox={`0 0 ${show * 54} 72`} aria-hidden="true">
      {Array.from({ length: show }, (_, i) => {
        const full = i < n;
        return (
          <g key={i} transform={`translate(${i * 54 + 3} 0)`}>
            <ellipse cx="24" cy="63" rx="24" ry="6" fill="#000" opacity=".45" />
            <path d="M3 24L7 18H41L45 24V56Q45 61 40 61H8Q3 61 3 56Z" fill={full ? '#ffc91f' : '#dfe6e6'} opacity={full ? 1 : 0.5} />
            {!full && <path d="M4 54h40v3q0 4-4 4H8q-4 0-4-4z" fill="#b5811a" opacity=".8" />}
            <path d="M3 24L7 18H41L45 24V56Q45 61 40 61H8Q3 61 3 56Z" fill="url(#am-glass)" />
            <path d="M7 4Q7 1 10 1H38Q41 1 41 4V18H7Z" fill={full ? '#f3efe4' : '#b9b4a6'} /><path d="M7 4Q7 1 10 1H38Q41 1 41 4V18H7Z" fill="url(#am-glass)" />
            <path d="M11 4v13M15 4v13M19 4v13M23 4v13M27 4v13M31 4v13M35 4v13" stroke="#a69f8d" strokeWidth="1.200" />
            {full && <path d="M9 27V54" stroke="#fff6d8" strokeWidth="3" strokeLinecap="round" opacity=".85" />}
          </g>
        );
      })}
    </svg>
  );
}
const BOOKS: [number, number, string, string, string][] = [[0, 52, '#0b7285', '#064553', '#57a5b3'], [5, 39, '#c23a0f', '#6b1d04', '#e58a5e'], [-2, 26, '#ffc91f', '#a86f00', '#ffe07a'], [3, 13, '#1b7a4b', '#0b3d28', '#6fb18b']];
const DrawPile = () => (
  <svg viewBox="-4 0 120 78" aria-hidden="true"><ellipse cx="58" cy="67" rx="56" ry="8" fill="#000" opacity=".4" />
    {BOOKS.map(([x, y, a, b, d]) => <g key={y} transform={`translate(${x} ${y})`}><path d="M6 0H96V13H6Z" fill={a} /><path d="M96 0L108 -7V6L96 13Z" fill={b} /><path d="M6 0L18 -7H108L96 0Z" fill={d} /><path d="M10 3H34V10H10Z" fill="#f3f8f5" /><path d="M40 6.500H88" stroke="#fff" strokeWidth="2" opacity=".6" /></g>)}
  </svg>
);
const DiscardBox = () => (
  <svg viewBox="8 0 112 74" aria-hidden="true"><ellipse cx="62" cy="65" rx="54" ry="7" fill="#000" opacity=".4" /><path d="M14 30L30 16H112L98 30Z" fill="#3a2a1c" /><path d="M30 16H112V44H30Z" fill="#7d5a34" /><path d="M34 20h20v20H34zM60 24h16v12H60zM82 20h22v8H82z" fill="#9aa1a3" /><path d="M14 30H98V64H14Z" fill="#c89a5e" /><path d="M98 30L112 16V50L98 64Z" fill="#8a6638" /><path d="M14 30H98" stroke="#efd0a0" strokeWidth="1.500" /><path d="M20 38H60V56H20Z" fill="#c23a0f" /><path d="M24 47H54" stroke="#fff" strokeWidth="3" /><path d="M36 26L62 4L70 12L46 32Z" fill="#9aa1a3" stroke="#5c6365" strokeWidth="1.200" /></svg>
);
