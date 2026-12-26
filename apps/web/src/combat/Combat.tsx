import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CARDS, cardBody, cardNumbers, ENEMIES, POTIONS, previewIntent, previewShot, TANKS, type CardInst, type RunView, type ShotPreview } from '@angle-mort/engine';
import { Icon } from '../art/icons.tsx';
import { assetImage } from '../art/manifest.ts';
import { Scene } from '../art/scenes.tsx';
import { SIZE_SCALE, drawTank } from '../art/tank.ts';
import { TankSprite } from '../art/TankSprite.tsx';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { act, sendHover, skipAnimations, useGame } from '../store/game.ts';
import { toast } from '../store/toast.ts';
import { useSettings } from '../store/settings.ts';
import { Btn, HpBar, Modal } from '../ui/kit.tsx';
import { hideTips, Tip } from '../ui/tip.tsx';
import { CardGrid } from '../ui/CardGrid.tsx';
import { RunBar } from '../ui/RunBar.tsx';
import { AwayBanner, Bubbles, SignalPad } from '../ui/coop.tsx';
import { PendingPanel } from '../ui/PendingPanel.tsx';
import { Hand, type HandApi } from './Hand.tsx';
import { layoutStage, type Slot } from './layout.ts';
import { CombatLog } from './Log.tsx';
import { Trajectory } from './Trajectory.tsx';
import { ArmorPair, flankOf, Intent, SeatMark, Statuses, UnitView, type Seat } from './UnitView.tsx';
import { usePlayback, type PointOf } from './usePlayback.ts';

type Sel = { k: 'card'; uid: string } | { k: 'potion'; slot: number } | null;
type Pile = 'draw' | 'discard' | 'exhaust';

export function Combat({ view }: { view: RunView }) {
  const i18n = useI18n(), { t, l } = i18n;
  const live = useGame((s) => s.view), waiting = useGame((s) => s.waiting.length > 0), hovers = useGame((s) => s.hovers), lobby = useGame((s) => s.lobby);
  const confirmEnd = useSettings((s) => s.confirmEnd);
  const c = view.combat!;
  const you = c.players.find((p) => p.playerId === view.you) ?? c.players[0]!;
  const meRun = view.players.find((p) => p.id === view.you)!;
  const over = live?.combat === undefined || live.phase !== 'combat';
  const coop = c.players.length > 1;

  const stage = useRef<HTMLDivElement>(null), fxRoot = useRef<HTMLDivElement>(null), aimPath = useRef<SVGPathElement>(null);
  const bodies = useRef(new Map<string, HTMLButtonElement>());
  const [size, setSize] = useState({ w: 1000, h: 500 });
  const [sel, setSel] = useState<Sel>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null); // cible touchée une première fois au doigt
  const [pile, setPile] = useState<Pile | null>(null);
  const [logOpen, setLog] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const [dragging, setDragging] = useState(false);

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
  const bodyOf = useCallback((id: string) => bodies.current.get(id)?.querySelector('.tank') ?? null, []);
  const { disp, banner, busy, acting } = usePlayback(view, fxRoot, pointOf, bodyOf, i18n);

  const others = c.players.filter((p) => p.playerId !== you.playerId);
  const foes = c.enemies.filter((e) => disp[e.id]?.alive ?? false);
  const place = useMemo(() => layoutStage(size.w, size.h, SIZE_SCALE[TANKS[you.unit.def as keyof typeof TANKS].look.size], others.length, foes.map((e) => SIZE_SCALE[ENEMIES[e.def]?.look.size ?? 'm']), foes.length > 0 && foes.every((e) => !!assetImage(`enemy/${e.def}`))),
    [size, you.unit.def, others.length, foes.map((e) => e.def).join()]);
  const seats: Seat[] = c.players.map((p, index) => ({ id: p.playerId, index, name: view.players.find((x) => x.id === p.playerId)?.name ?? '' }));
  const seatOf = (id: string): Seat | undefined => seats.find((s) => s.id === id);

  // ── règles de jeu locales : seulement pour l'interface, le serveur tranche ──
  const pending = meRun.pending;
  const locked = over || waiting || you.ready || !!pending || !you.unit.alive || c.side !== 'players';
  const costOf = (card: CardInst): number | 'X' | 'unplayable' => cardNumbers(view, view.you, card).cost.now;
  const playable = useCallback((card: CardInst): boolean => { const cost = costOf(card); return cost !== 'unplayable' && (cost === 'X' || cost <= you.energy); }, [view]);
  const targetKind = (s: Sel): 'enemy' | 'ally' | 'none' => {
    if (!s) return 'none';
    if (s.k === 'potion') return POTIONS[meRun.potions[s.slot] ?? '']?.target ?? 'none';
    const card = you.hand.find((h) => h.uid === s.uid);
    return card && CARDS[card.id] ? cardBody(card).target : 'none';
  };
  const livingAllies = others.filter((p) => p.unit.alive);
  const targetsFor = (s: Sel): string[] => {
    const k = targetKind(s);
    return k === 'enemy' ? c.enemies.filter((e) => e.alive).map((e) => e.id) : k === 'ally' ? (livingAllies.length ? livingAllies.map((p) => p.unit.id) : [you.unit.id]) : [];
  };
  const needsTarget = useCallback((card: CardInst): boolean => {
    const k = CARDS[card.id] ? cardBody(card).target : 'none';
    return k === 'enemy' || (k === 'ally' && livingAllies.length > 0);
  }, [livingAllies.length]);

  const legal = sel ? targetsFor(sel) : [];
  const sole = legal.length === 1 ? legal[0]! : null;
  const target = hot && legal.includes(hot) ? hot : sole;

  useEffect(() => { if (sel?.k === 'card' && !you.hand.some((h) => h.uid === sel.uid)) { setSel(null); setHot(null); setArmed(null); } }, [you.hand, sel]);
  useEffect(() => { setAskEnd(false); }, [c.turn, you.energy, you.hand.length]);
  useEffect(() => { sendHover(sel?.k === 'card' ? sel.uid : null, sel ? target : null); }, [sel, target]);

  const clear = (): void => { setSel(null); setHot(null); setArmed(null); };
  const fire = (s: Sel, to: string | null): void => {
    if (!s) return;
    if (over || waiting) return;
    if (s.k === 'card') {
      const card = you.hand.find((h) => h.uid === s.uid);
      if (!card) return;
      if (you.ready) { toast(t('combat.undoReady')); return; }
      if (locked) return;
      if (!playable(card)) { sfx('error'); toast(t(costOf(card) === 'unplayable' ? 'err.unplayable' : 'err.no-energy'), 'bad'); return; }
      const need = targetsFor(s);
      if (need.length && !to && need.length > 1) return;
      sfx('card');
      act({ t: 'play', card: s.uid, ...(need.length && { target: to ?? need[0]! }) });
    } else {
      if (locked) return;
      const need = targetsFor(s);
      if (need.length > 1 && !to) return;
      sfx('energy');
      act({ t: 'potion', slot: s.slot, ...(need.length && { target: to ?? need[0]! }) });
    }
    clear();
  };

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
  const game = useRef({ fire, unitAt, targetsFor, playable, needsTarget });
  game.current = { fire, unitAt, targetsFor, playable, needsTarget };
  const handApi = useMemo<HandApi>(() => ({
    select: (uid) => { hideTips(); setArmed(null); setHot(null); setSel(uid ? { k: 'card', uid } : null); if (uid) sfx('hover'); },
    drag: (uid, at) => {
      setDragging(!!at);
      const s: Sel = { k: 'card', uid }, path = aimPath.current, root = stage.current;
      if (!at || !root) { path?.setAttribute('d', ''); setHot(null); return; }
      const ids = game.current.targetsFor(s), over2 = game.current.unitAt(at.x, at.y, ids);
      setHot(over2);
      if (path && ids.length > 0) {
        const o = root.getBoundingClientRect(), from = document.querySelector(`[data-card="${CSS.escape(uid)}"]`)?.getBoundingClientRect();
        const x0 = (from ? from.left + from.width / 2 : at.x) - o.left, y0 = (from ? from.top : at.y) - o.top;
        const x1 = at.x - o.left, y1 = at.y - o.top;
        path.setAttribute('d', over2 ? '' : `M${x0} ${y0}Q${x0} ${(y0 + y1) / 2} ${x1} ${y1}`);
      }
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
  }), []);

  // ── clavier ──
  const endTurn = useCallback((): void => {
    if (over || waiting) return;
    if (you.ready) { sfx('click'); act({ t: 'ready', on: false }); return; }
    if (locked) return;
    if (confirmEnd && !askEnd && you.hand.some(playable) && you.energy > 0) { setAskEnd(true); return; }
    setAskEnd(false); clear(); sfx('ready');
    act({ t: 'ready', on: true });
  }, [over, waiting, you, locked, confirmEnd, askEnd, playable]);
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement) return;
      const digit = /^Digit(\d)$/.exec(e.code)?.[1] ?? /^(\d)$/.exec(e.key)?.[1];
      if (digit !== undefined) {
        const card = you.hand[(Number(digit) + 9) % 10];
        if (card) { e.preventDefault(); handApi.select(sel?.k === 'card' && sel.uid === card.uid ? null : card.uid); }
      } else if (e.key === 'Tab' && sel && legal.length > 0) {
        e.preventDefault();
        const i = target ? legal.indexOf(target) : -1;
        setHot(legal[(i + (e.shiftKey ? -1 : 1) + legal.length) % legal.length] ?? null);
      } else if (e.key === 'Enter' && sel) { e.preventDefault(); fire(sel, target); }
      else if (e.key === 'Escape') { clear(); setAskEnd(false); }
      else if (e.key.toLowerCase() === 'e') { e.preventDefault(); endTurn(); }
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
  const intents = useMemo(() => new Map(c.enemies.filter((e) => e.alive).map((e) => { try { return [e.id, previewIntent(view, e.id)] as const; } catch { return [e.id, { kind: 'unknown' as const, targets: e.targets }] as const; } })), [view]);
  const threat = [...intents.values()].reduce((sum, i) => sum + (i.shots && i.targets.includes(view.you) ? i.shots.dmg * i.shots.hits : 0), 0);

  const pickUnit = (id: string, touch: boolean): void => {
    if (!sel || !legal.includes(id)) return;
    if (touch && armed !== id && preview === null && targetKind(sel) !== 'enemy') { fire(sel, id); return; }
    if (touch && armed !== id) { setArmed(id); setHot(id); return; }
    fire(sel, id);
  };
  const refs = useRef(new Map<string, (el: HTMLButtonElement | null) => void>());
  const setBody = (id: string): ((el: HTMLButtonElement | null) => void) => {
    let f = refs.current.get(id);
    if (!f) refs.current.set(id, f = (el) => { if (el) bodies.current.set(id, el); else bodies.current.delete(id); });
    return f;
  };

  const nameOf = (e: { def: string; id: string }): string => {
    const same = c.enemies.filter((x) => x.def === e.def), base = l(ENEMIES[e.def]?.name);
    return same.length > 1 ? `${base} ${String.fromCharCode(65 + same.findIndex((x) => x.id === e.id))}` : base;
  };
  const allyTag = (id: string): React.ReactNode => {
    const h = hovers[id], run = view.players.find((p) => p.id === id);
    if (!h?.card) return null;
    const known = run?.deck.find((d) => d.uid === h.card), foe = c.enemies.find((e) => e.id === h.target);
    return <span className="ally-think"><Icon name="cards" size="1.1em" />{known ? l(CARDS[known.id]?.name) : t('combat.aCard')}{foe && <> <Icon name="aim" size="1em" /> {nameOf(foe)}</>}</span>;
  };
  const readyCount = c.players.filter((p) => p.ready || !p.unit.alive).length;
  const meDisp = disp[you.unit.id];
  const meIndex = seatOf(you.playerId)?.index ?? 0;

  return (
    <div className={`combat ${place.portrait ? 'portrait' : 'landscape'} ${place.compact ? 'is-compact' : ''} ${place.portrait && foes.length > 3 ? 'crowded' : ''} ${sel ? 'choosing' : ''} ${dragging ? 'dragging' : ''}`} data-act={view.act}>
      <Scene act={view.act} kind="combat" />
      <RunBar view={view} hp={meDisp?.hp} onPotion={locked ? undefined : (slot) => { hideTips(); setHot(null); setSel(sel?.k === 'potion' && sel.slot === slot ? null : { k: 'potion', slot }); }} activePotion={sel?.k === 'potion' ? sel.slot : null} onLog={() => setLog(true)} />

      <div className="stage" ref={stage} onClick={(e) => { if (e.target !== e.currentTarget) return; if (busy) skipAnimations(); clear(); }}>
        {others.map((p, i) => {
          const run = view.players.find((x) => x.id === p.playerId), d = disp[p.unit.id], slot: Slot | undefined = place.allies[i], seat = seatOf(p.playerId), net = lobby?.players.find((x) => x.id === p.playerId);
          if (!run || !d || !slot) return null;
          const can = legal.includes(p.unit.id);
          return (
            <div key={p.playerId} className={`ally sheet ${slot.compact ? 'ally-small' : ''} ${d.alive ? '' : 'dead'} ${can ? 'targetable' : ''} ${hot === p.unit.id ? 'hovered' : ''} ${net && !net.connected ? 'away' : ''}`} style={{ left: slot.x, top: slot.y, width: slot.w, height: slot.h }}>
              <button type="button" className="ally-hit" ref={setBody(p.unit.id)} tabIndex={can ? 0 : -1} aria-label={t('combat.allyAria', { name: run.name, hp: d.hp, max: d.maxHp })} onClick={(e) => pickUnit(p.unit.id, (e.nativeEvent as PointerEvent).pointerType === 'touch')} onPointerEnter={(e) => { if (e.pointerType === 'mouse' && can) setHot(p.unit.id); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHot(null); }}>
                <TankSprite look={TANKS[p.unit.def as keyof typeof TANKS].look} asset={`tank/${p.unit.def}`} />
              </button>
              <div className="ally-info">
                <div className="ally-name"><SeatMark i={seat?.index ?? 0} /><b>{run.name}</b>{net && !net.connected ? <Icon name="plug" size="1.2em" title={t('coop.away')} /> : p.ready ? <span className="ally-ready"><Icon name="check" size="1em" title={t('combat.ready')} /></span> : null}</div>
                <div className="ally-row">{d.plating > 0 && <span className="plate-plating"><Icon name="plating" size="1.1em" />{d.plating}</span>}<HpBar hp={d.hp} max={d.maxHp} plating={d.plating} label={t('combat.hpOf', { name: run.name })} /><b>{d.hp}</b></div>
                <div className="ally-row ally-extra"><ArmorPair front={d.armor} flank={flankOf(d.armor, p.stance === 'face' && p.unit.def === 'rempart')} base={p.unit.baseArmor} /><span title={t('combat.handN', { n: p.hand.length })}><Icon name="cards" size="1.2em" />{p.hand.length}</span><span title={t('combat.energyN', { n: p.energy })}><Icon name="energy" size="1.1em" />{p.energy}</span></div>
                {slot.h > 90 && <Statuses statuses={d.statuses} compact room={slot.w * 0.6} />}
                {allyTag(p.playerId)}
              </div>
            </div>
          );
        })}

        {meDisp && <UnitView id={you.unit.id} side="player" def={you.unit.def} name={coop ? meRun.name : l(TANKS[meRun.tank].name)} slot={place.me} disp={meDisp} baseArmor={you.unit.baseArmor} faceStance={you.stance === 'face' && meRun.tank === 'rempart'}
          spriteRef={setBody(you.unit.id)} targetable={legal.includes(you.unit.id) && legal.length > 1} hovered={hot === you.unit.id} onPick={(touch) => pickUnit(you.unit.id, touch)}
          seat={coop ? meIndex : undefined}
          under={<div className="me-extra">
            {threat > 0 && !over && <Tip className="threat" label={t('combat.threat', { n: threat })} body={<div className="item-info"><strong>{t('combat.threat', { n: threat })}</strong><p>{t('combat.threatTip')}</p></div>}><Icon name="dmg" size="1.2em" />{threat}</Tip>}
            {meRun.tank === 'demonteur' && <Tip className="partsn" label={t('combat.partsN', { n: you.parts })} body={<p>{t('combat.partsTip')}</p>}><Icon name="part" size="1.3em" /><b>{you.parts}</b></Tip>}
            {meRun.tank === 'rempart' && <button type="button" className="stance-btn" disabled={locked || you.stanceUsed} onClick={() => { sfx('click'); act({ t: 'stance', is: you.stance === 'face' ? 'mobile' : 'face' }); }} aria-label={t(you.stance === 'face' ? 'stance.toMobile' : 'stance.toFace')} title={t(you.stance === 'face' ? 'stance.toMobile' : 'stance.toFace')}><Icon name={you.stance === 'face' ? 'face' : 'mobile'} size="1.5em" /><span>{t(you.stance === 'face' ? 'stance.face' : 'stance.mobile')}</span>{!you.stanceUsed && <Icon name="next" size="1em" />}</button>}
          </div>} />}

        {foes.map((e, i) => {
          const d = disp[e.id], slot = place.enemies[i], def = ENEMIES[e.def], intent = intents.get(e.id);
          if (!d || !slot || !def) return null;
          const can = legal.includes(e.id), stale = busy && d.move !== e.move;
          return <UnitView key={e.id} id={e.id} side="enemy" def={e.def} name={nameOf(e)} slot={slot} disp={d} baseArmor={e.baseArmor} targetable={can} hovered={target === e.id || acting === e.id}
            targetLabel={t('combat.targetAria', { name: nameOf(e), hp: d.hp, armor: d.armor })} spriteRef={setBody(e.id)}
            onHover={(on) => { if (sel) setHot(on ? e.id : null); }} onPick={(touch) => pickUnit(e.id, touch)}
            aimed={coop && slot.compact && intent && !stale ? seats.filter((x) => intent.targets.includes(x.id)) : undefined}
            intent={intent && !stale ? <Intent intent={intent} moveId={e.move} def={def} you={view.you} seats={seats} compact={slot.compact} /> : undefined}
            tag={c.players.some((p) => p.playerId !== view.you && e.touchedBy.includes(p.playerId)) && coop && !you.crossfired.includes(e.id) && c.side === 'players' ? <Tip className="cross-tag" label={t('traj.crossfire')} body={<p>{t('combat.crossTip')}</p>}><Icon name="crossfire" size="1.4em" /></Tip> : undefined} />;
        })}

        <svg className="aim" width={size.w} height={size.h} aria-hidden="true"><path ref={aimPath} /></svg>
        {preview && <Trajectory preview={preview} shooter={you.unit.id} pointOf={pointOf} width={size.w} height={size.h} compact={place.compact} />}
        <div className="fx-root" ref={fxRoot} aria-hidden="true" />
        {armed && sel && <Btn kind="red" className="confirm-shot" onClick={() => fire(sel, armed)} icon="aim">{t('combat.fireAt')}</Btn>}
        {banner && <div key={banner.key} className={`turn-banner turn-${banner.side}`} aria-hidden="true"><span>{banner.side === 'players' ? t('combat.turnN', { n: banner.turn }) : t('combat.enemyTurn')}</span></div>}
        <Bubbles seats={seats} pointOf={pointOf} />
      </div>

      <div className="deckbar">
        <div className="energy" role="status" aria-label={t('combat.energyAria', { n: you.energy })}>
          <EnergyPots n={you.energy} max={TANKS[meRun.tank].energy} />
          <div className="sheet energy-n"><b className="wide">{you.energy}</b><span>{t('combat.energy')}</span></div>
        </div>
        <button type="button" className="pile pile-draw" onClick={() => { sfx('click'); setPile('draw'); }} aria-label={t('combat.drawAria', { n: you.draw.length })}><DrawPile /><span className="sheet pile-n"><i>{t('combat.draw')}</i><b className="wide">{you.draw.length}</b></span></button>
        <Hand view={view} hand={over ? [] : you.hand} selected={sel?.k === 'card' ? sel.uid : null} needsTarget={needsTarget} playable={playable} locked={locked} targetId={target} api={handApi} compact={place.compact} />
        {!you.unit.alive && !over && <p className="down-note sheet" role="status">{t('combat.down')}</p>}
        <div className="end">
          {coop && <SignalPad target={target} />}
          <Btn kind="arrow" className={`end-btn ${you.ready && you.unit.alive ? 'is-ready' : ''} ${!locked && !you.hand.some(playable) ? 'nudge' : ''}`} disabled={over || !you.unit.alive || (!you.ready && locked)} onClick={endTurn} aria-keyshortcuts="E">
            {over ? t('combat.over') : !you.unit.alive ? t('combat.downShort') : you.ready ? t('combat.cancelReady') : askEnd ? t('combat.sureEnd', { n: you.energy }) : coop ? t('combat.readyBtn') : t('combat.end')}
          </Btn>
          {coop && <small className="ready-n">{t('combat.readyN', { n: readyCount, max: c.players.length })}</small>}
        </div>
        <div className="pile-group">
          {you.exhaust.length > 0 && <button type="button" className="exhaust-btn sheet" onClick={() => setPile('exhaust')} aria-label={t('combat.exhaustAria', { n: you.exhaust.length })}><Icon name="exhaust" size={22} /><b>{you.exhaust.length}</b></button>}
          <button type="button" className="pile pile-discard" onClick={() => { sfx('click'); setPile('discard'); }} aria-label={t('combat.discardAria', { n: you.discard.length })}><DiscardBox /><span className="sheet pile-n"><i>{t('combat.discard')}</i><b className="wide">{you.discard.length}</b></span></button>
        </div>
      </div>

      {busy && !place.compact && <button type="button" className="skip" onClick={skipAnimations}>{t('combat.skip')}</button>}
      {coop && <AwayBanner />}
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
            <path d="M3 24L7 18H41L45 24V56Q45 61 40 61H8Q3 61 3 56Z" fill={full ? '#e9a91f' : '#dfe6e6'} opacity={full ? 1 : 0.5} />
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
const BOOKS: [number, number, string, string, string][] = [[0, 52, '#2c5f7d', '#16303e', '#6b8fa4'], [5, 39, '#8a2a12', '#451509', '#ad6a59'], [-2, 26, '#d59a2c', '#6a4d16', '#e2b86b'], [3, 13, '#b3281a', '#5a140d', '#ca685f']];
const DrawPile = () => (
  <svg viewBox="-4 0 120 78" aria-hidden="true"><ellipse cx="58" cy="67" rx="56" ry="8" fill="#000" opacity=".4" />
    {BOOKS.map(([x, y, a, b, d]) => <g key={y} transform={`translate(${x} ${y})`}><path d="M6 0H96V13H6Z" fill={a} /><path d="M96 0L108 -7V6L96 13Z" fill={b} /><path d="M6 0L18 -7H108L96 0Z" fill={d} /><path d="M10 3H34V10H10Z" fill="#f6f5f0" /><path d="M40 6.500H88" stroke="#fff" strokeWidth="2" opacity=".6" /></g>)}
  </svg>
);
const DiscardBox = () => (
  <svg viewBox="8 0 112 74" aria-hidden="true"><ellipse cx="62" cy="65" rx="54" ry="7" fill="#000" opacity=".4" /><path d="M14 30L30 16H112L98 30Z" fill="#3a2a1c" /><path d="M30 16H112V44H30Z" fill="#7d5a34" /><path d="M34 20h20v20H34zM60 24h16v12H60zM82 20h22v8H82z" fill="#9aa1a3" /><path d="M14 30H98V64H14Z" fill="#c89a5e" /><path d="M98 30L112 16V50L98 64Z" fill="#8a6638" /><path d="M14 30H98" stroke="#efd0a0" strokeWidth="1.500" /><path d="M20 38H60V56H20Z" fill="#b3281a" /><path d="M24 47H54" stroke="#fff" strokeWidth="3" /><path d="M36 26L62 4L70 12L46 32Z" fill="#9aa1a3" stroke="#5c6365" strokeWidth="1.200" /></svg>
);
