import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CARDS, STATUSES, type RunView } from '@angle-mort/engine';
import { sfx } from '../audio/audio.ts';
import type { I18n } from '../i18n/index.ts';
import { batchDone, fighting, useGame, type Batch } from '../store/game.ts';
import { motionReduced, useSettings } from '../store/settings.ts';
import { FxLayer, type Point } from './fx.ts';
import { aimOf, applyBeat, applyImpact, dispOf, toBeats, type Beat, type Disp } from './playback.ts';

export type PointOf = (id: string, at: 'muzzle' | 'hit' | 'mid') => Point | null;
export interface Banner { key: number; side: 'players' | 'enemies' | 'lost'; turn: number }
/** Tour ennemi à l'écran : qui agit, avec quelle action, et qui a déjà agi. */
export interface FoeTurn { unit: string | null; move: string; done: readonly string[] }
const IDLE: FoeTurn = { unit: null, move: '', done: [] };

/**
 * Joue la file d'événements sans jamais bloquer : le joueur agit sur l'état réel pendant que l'affichage
 * rattrape son retard, d'autant plus vite que la file est longue.
 */
export function usePlayback(view: RunView, fxRoot: RefObject<HTMLDivElement | null>, pointOf: PointOf, bodyOf: (id: string) => Element | null, i18n: I18n): { disp: Disp; banner: Banner | null; busy: boolean; foe: FoeTurn } {
  const queue = useGame((s) => s.queue);
  const [disp, setDisp] = useState<Disp>(() => dispOf(view));
  const [banner, setBanner] = useState<Banner | null>(null);
  const [foe, setFoe] = useState<FoeTurn>(IDLE);
  /** Ennemi en train d'agir, et tanks sur qui il a déjà lancé quelque chose. */
  const actor = useRef<{ id: string; tossed: Set<string> } | null>(null);
  const live = useRef(disp);
  const running = useRef<number | null>(null);
  const layer = useRef<FxLayer | null>(null);
  /** Dégâts déjà faits par la rafale en cours, par cible : un seul nombre qui monte, plutôt qu'une pluie. */
  const burst = useRef(new Map<string, { sum: number; at: number }>());
  const latest = useRef({ pointOf, bodyOf, i18n });
  latest.current = { pointOf, bodyOf, i18n };

  const put = useCallback((d: Disp) => { live.current = d; setDisp(d); }, []);
  useEffect(() => { if (fxRoot.current) layer.current = new FxLayer(fxRoot.current); return () => layer.current?.clear(); }, [fxRoot]);

  // Début de combat : chacun roule jusqu'à sa place. Réglé avant le premier affichage, sinon on les verrait sauter.
  useLayoutEffect(() => {
    if (!fxRoot.current || !useGame.getState().queue[0]?.events.some((e) => e.e === 'combatStart')) return;
    const fx = new FxLayer(fxRoot.current);
    fx.speed = useSettings.getState().speed; fx.calm = motionReduced();
    Object.keys(live.current).forEach((id, i) => { const foe = id.startsWith('e:'); fx.driveIn(latest.current.bodyOf(id), foe ? -1 : 1, 170 + (foe ? i * 90 : 0)); });
    if (!fx.calm) sfx('drive');
  }, [fxRoot]);

  useEffect(() => {
    const batch = queue[0];
    if (!batch) {
      running.current = null;
      actor.current = null;
      setFoe(IDLE);
      // Combat fini : cette vue date d'avant le dernier coup, on garde ce que l'animation a montré.
      if (fighting(useGame.getState().view)) put(dispOf(view));
      return;
    }
    if (running.current === batch.id) return;
    running.current = batch.id;
    const current = (): boolean => running.current === batch.id;
    void play(batch, current).finally(() => {
      if (!current()) return;
      // Recalage : l'état reçu fait foi, quoi qu'aient montré les événements.
      if (batch.after.combat) put(dispOf(batch.after));
      batchDone(batch.id);
    });

    async function play(b: Batch, ok: () => boolean): Promise<void> {
      const fx = layer.current;
      if (!fx) return;
      const you = `p:${b.after.you}`, foes = b.events.some((e) => e.e === 'enemyMove');
      const tune = (): void => {
        const behind = useGame.getState().queue.length;
        // Le tour ennemi garde son rythme : c'est là qu'on doit comprendre ce qu'on encaisse, même si un allié joue déjà.
        fx.speed = useSettings.getState().speed * (foes ? (behind > 2 ? 1.5 : 1) : behind > 2 ? 4 : behind > 1 ? 2.2 : 1);
        fx.calm = motionReduced();
      };
      const beats = toBeats(b.events);
      for (const [i, beat] of beats.entries()) {
        if (!ok()) return;
        tune();
        await show(beat, fx, you, b, aimOf(beats, i));
      }
    }

    /** Bas des chenilles, dans le repère du terrain. */
    function groundOf(el: Element | null): number | null { const r = el?.getBoundingClientRect(), o = fxRoot.current?.getBoundingClientRect(); return r && o ? r.top - o.top + r.height * 0.88 : null; }
    async function show(ev: Beat, fx: FxLayer, you: string, b: Batch, aim: string | null): Promise<void> {
      const { pointOf: at, bodyOf: body, i18n: { t } } = latest.current;
      // Au premier lot, l'affichage part déjà de l'état final : on n'y rejoue pas les gains.
      const next = (): void => { if (!b.events.some((e) => e.e === 'combatStart')) put(applyBeat(live.current, ev, b.after)); };
      /** L'ennemi qui agit lance quelque chose sur ce tank : on le voit partir, une fois par action. */
      const toss = async (unit: string, tone: string): Promise<void> => {
        const a = actor.current;
        if (!a || !unit.startsWith('p:') || a.tossed.has(unit)) return;
        a.tossed.add(unit);
        const from = at(a.id, 'muzzle'), to = at(unit, 'mid');
        if (from && to) { sfx('card'); await fx.toss(from, to, tone); }
      };
      switch (ev.e) {
        case 'shot': {
          const enemy = ev.shooter.startsWith('e:'), first = ev.segments[0], ammo = first?.ammo ?? 'ap', big = (first?.dmg ?? 0) >= 18 || ammo === 'heat';
          const nest = ev.turret ? document.querySelector(`[data-turret="${CSS.escape(ev.turret)}"]`) : null, o = fxRoot.current?.getBoundingClientRect(), nr = nest?.getBoundingClientRect();
          const nestAt = nr && o && nr.width ? { x: nr.right - o.left - nr.width * 0.12, y: nr.top - o.top + nr.height * 0.42 } : null;
          if (ammo === 'mg') {
            // Rafale : les petits obus s'enchaînent sans attendre, et les dégâts s'additionnent à l'écran.
            for (const [i, seg] of ev.segments.entries()) {
              const from = i === 0 ? nestAt ?? at(seg.from, 'muzzle') : at(seg.from, 'hit'), to = at(seg.to, 'mid');
              if (!from || !to) { put(applyImpact(live.current, seg)); continue; }
              if (i === 0) { sfx('pellet'); if (!nestAt) fx.nudge(body(ev.shooter), enemy ? -1 : 1); }
              await fx.tracer(from, to);
              put(applyImpact(live.current, seg));
              fx.ping(to, seg.result === 'pierce'); sfx(seg.result === 'pierce' ? 'ping' : 'pong');
              if (seg.dmg > 0) {
                const now = performance.now(), last = burst.current.get(seg.to), sum = (last && now - last.at < 700 ? last.sum : 0) + seg.dmg;
                burst.current.set(seg.to, { sum, at: now });
                fx.tally(seg.to, to, `−${sum}`);
                fx.hit(body(seg.to), to.x >= from.x ? 1 : -1, 0.25);
              }
            }
            return;
          }
          for (const [i, seg] of ev.segments.entries()) {
            const from = i === 0 && nestAt ? nestAt : seg.from === ev.shooter && i === 0 ? at(seg.from, 'muzzle') : at(seg.from, 'hit'), to = at(seg.to, seg.why === 'aimed' ? 'hit' : 'mid');
            if (!from || !to) { put(applyImpact(live.current, seg)); continue; }
            if (i === 0) { actor.current?.tossed.add(seg.to); sfx(big ? 'shotHeavy' : enemy ? 'enemyShot' : 'shot'); if (!nestAt) fx.recoil(body(ev.shooter), enemy ? -1 : 1); }
            await fx.shell(from, to, big, i === 0, enemy, ammo);
            put(applyImpact(live.current, seg));
            const dir = to.x >= from.x ? 1 : -1, heavy = big || seg.dmg >= 15, floor = groundOf(body(seg.to));
            const mine = seg.to === you, keep = enemy ? 1250 : 820;
            const detail = t(seg.facing === 'flank' ? 'fx.vsFlank' : 'fx.vsFront', { pen: seg.pen, armor: seg.armor, n: seg.chance });
            // Un Explosif souffle sa cible même quand il ne perce pas.
            if (seg.result === 'pierce' || (seg.ammo === 'he' && seg.dmg + seg.absorbed > 0)) {
              const blast = seg.result !== 'pierce';
              sfx('pierce'); if (heavy) sfx('thud');
              fx.pierce(to, heavy); fx.hit(body(seg.to), dir, heavy ? 1.5 : 1); if (floor) fx.litter(to, floor, heavy ? 7 : 4);
              if (heavy && !mine) fx.shake(fxRoot.current?.parentElement, 0.7);
              await fx.wait(45); await fx.freeze(heavy ? 95 : 55);
              fx.callout('pierce', to, t(blast ? 'fx.blast' : seg.why === 'through' ? 'fx.through' : seg.over ? 'fx.over' : 'fx.pierce'), detail, keep);
              if (mine && seg.dmg > 0) fx.hurt(seg.dmg >= 15 ? 1.4 : 0.8);
              if (seg.absorbed > 0) { fx.number({ x: to.x - 26, y: to.y }, `${seg.absorbed}`, 'fx-absorb'); sfx('blocked'); }
              if (seg.dmg > 0 || seg.absorbed === 0) fx.number(to, `−${seg.dmg}`, seg.dmg >= 15 ? 'fx-dmg fx-big' : 'fx-dmg');
              if (seg.wear < 0) fx.number({ x: to.x + 30, y: to.y + 18 }, t('fx.armor', { n: seg.wear }), 'fx-wear');
              await fx.wait(enemy ? 430 : 200);
            } else {
              sfx('ricochet'); fx.ricochet(to); fx.hit(body(seg.to), dir, 0.35);
              if (!ev.segments[i + 1]) { sfx('skid'); fx.deflect(to, dir); }
              await fx.wait(30); await fx.freeze(30);
              fx.callout('ricochet', to, t(seg.why === 'return' ? 'fx.return' : 'fx.ricochet'), detail, keep);
              if (seg.wear < 0) { fx.number({ x: to.x + 24, y: to.y + 14 }, t('fx.armor', { n: seg.wear }), 'fx-wear'); sfx('wear'); }
              await fx.wait(enemy ? 380 : 150);
            }
            if (seg.crossfire) fx.number({ x: to.x, y: to.y - 30 }, t('traj.crossfire'), 'fx-cross');
          }
          await fx.wait(110);
          return;
        }
        case 'damage': {
          if (ev.source === 'direct') await toss(ev.unit, '#d43f12');
          next();
          if (ev.unit === you && ev.n > 0) fx.hurt(0.6);
          const p = at(ev.unit, 'mid');
          if (ev.source === 'mine' && p) { sfx('shotHeavy'); sfx('thud'); fx.pierce({ x: p.x, y: p.y + 34 }, true); fx.hit(body(ev.unit), ev.unit.startsWith('e:') ? 1 : -1, 1.4); const ground = groundOf(body(ev.unit)); if (ground) fx.litter(p, ground, 6); fx.shake(fxRoot.current?.parentElement, 0.6); await fx.freeze(70); fx.callout('pierce', p, t('fx.mines'), '', 820); }
          else sfx(ev.source === 'incendie' ? 'fire' : 'damage');
          if (p) { fx.number(p, `−${ev.n}`, 'fx-dmg'); fx.shake(body(ev.unit), 0.6); if (ev.absorbed > 0) fx.number({ x: p.x - 26, y: p.y }, `${ev.absorbed}`, 'fx-absorb'); }
          return fx.wait(actor.current ? 380 : 220);
        }
        case 'heal': { next(); sfx('heal'); const p = at(ev.unit, 'mid'); if (p) fx.number(p, `+${ev.n}`, 'fx-heal'); return fx.wait(180); }
        case 'plating': { next(); if (ev.n > 0) { sfx('plating'); const p = at(ev.unit, 'mid'); if (p) fx.number(p, `+${ev.n}`, 'fx-plate'); return fx.wait(actor.current ? 340 : 150); } return; }
        case 'armor': {
          next();
          if (ev.reason === 'expire') return;
          sfx(ev.n > 0 ? 'plating' : 'tear');
          const p = at(ev.unit, 'mid');
          if (p) fx.number({ x: p.x + 20, y: p.y + 10 }, t('fx.armor', { n: ev.n > 0 ? `+${ev.n}` : ev.n }), ev.n > 0 ? 'fx-armor' : 'fx-wear');
          return fx.wait(180);
        }
        case 'status': {
          const bad = STATUSES[ev.id].kind === 'debuff';
          if (ev.id === 'breche') { next(); return; } // l'impact l'a déjà montré
          if (bad && ev.n > 0) await toss(ev.unit, '#8d5aa6');
          next();
          if (ev.n <= 0) return;
          sfx(bad ? 'debuff' : 'buff');
          const p = at(ev.unit, 'mid');
          if (p) fx.number({ x: p.x, y: p.y - 12 }, `${latest.current.i18n.l(STATUSES[ev.id].name)} +${ev.n}`, bad ? 'fx-debuff' : 'fx-buff');
          return fx.wait(actor.current ? 420 : 170);
        }
        case 'blockedByVernis': { const p = at(ev.unit, 'mid'); sfx('blocked'); if (p) fx.number(p, t('fx.varnish'), 'fx-buff'); return fx.wait(200); }
        case 'turnStart':
          next();
          actor.current = null;
          setFoe(IDLE);
          sfx('turn');
          setBanner({ key: performance.now(), side: ev.side, turn: ev.turn });
          return fx.wait(ev.side === 'enemies' ? 780 : 260);
        case 'enemyMove': {
          // Un temps mort sépare deux ennemis, puis celui qui agit s'avance, dit ce qu'il fait et montre qui il vise.
          if (actor.current) await fx.wait(260);
          actor.current = { id: ev.unit, tossed: new Set() };
          setFoe((f) => ({ unit: ev.unit, move: ev.move, done: f.unit ? [...f.done, f.unit] : f.done }));
          const from = aim && at(ev.unit, 'muzzle'), to = aim && at(aim, 'hit');
          await fx.wait(320);
          if (from && to) fx.aimLine(from, to, 620);
          return fx.wait(aim ? 420 : 300);
        }
        case 'cardAdded': {
          if (!actor.current || ev.where === 'deck') return;
          const id = `p:${ev.player}`, name = latest.current.i18n.l(CARDS[ev.card.id]?.name);
          await toss(id, '#5c6b70');
          const p = at(id, 'mid');
          sfx('debuff');
          if (p && name) fx.number({ x: p.x, y: p.y - 12 }, `+1 ${name}`, 'fx-debuff');
          return fx.wait(420);
        }
        case 'cardPlayed': if (ev.player !== b.after.you) { sfx('card'); await fx.wait(120); } return;
        case 'energy': if (ev.player === b.after.you && ev.n > 0) sfx('energy'); return;
        case 'exhaust': if (ev.player === b.after.you) sfx('exhaust'); return;
        case 'relicTrigger': {
          if (ev.player !== b.after.you) return;
          sfx('relic');
          document.querySelector(`[data-relic="${CSS.escape(ev.id)}"]`)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.5)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 420 });
          return;
        }
        case 'parts': { const p = at(`p:${ev.player}`, 'mid'); if (p && ev.n > 0) fx.number({ x: p.x - 30, y: p.y - 16 }, t('fx.parts', { n: ev.n }), 'fx-part'); if (ev.n > 0) sfx('coin'); return; }
        case 'potionUsed': sfx('energy'); return fx.wait(140);
        case 'stance': sfx('drive'); return fx.wait(120);
        case 'turret': {
          next();
          if (ev.what === 'fire') return fx.wait(90);
          sfx(ev.what === 'deploy' ? 'summon' : 'buff');
          await fx.wait(30);
          const el = document.querySelector(`[data-turret="${CSS.escape(ev.uid)}"]`);
          if (!fx.calm) el?.animate(ev.what === 'deploy' ? [{ transform: 'translateY(-60px) scale(.6)', opacity: 0 }, { transform: 'translateY(4px) scale(1.12,.86)', opacity: 1, offset: 0.7 }, { transform: 'none' }] : [{ transform: 'none' }, { transform: 'scale(1.35)', offset: 0.35 }, { transform: 'none' }], { duration: 380 / fx.speed, easing: 'ease-in' });
          return fx.wait(ev.what === 'deploy' ? 320 : 120);
        }
        case 'summon': next(); sfx('summon'); return fx.wait(320);
        case 'overdrive': {
          sfx('drive');
          const first = b.after.combat?.enemies.find((e) => e.alive), p = first && at(first.id, 'mid');
          if (p) fx.callout('ricochet', p, t('fx.overdrive'), '', 1000);
          return fx.wait(480);
        }
        case 'phase': { sfx('drive'); const p = at(ev.unit, 'mid'); if (p) fx.callout('ricochet', p, t('fx.phase'), '', 1000); fx.shake(body(ev.unit), 1.6); return fx.wait(480); }
        case 'escape': sfx('drive'); next(); return fx.wait(300);
        case 'death': { const p = at(ev.unit, 'mid'); if (p) { sfx('death'); fx.death(p); if (ev.unit === you) fx.shake(fxRoot.current?.parentElement, 1.5); } await fx.wait(ev.unit === you ? 520 : 260); next(); return fx.wait(ev.unit === you ? 420 : 200); }
        case 'ready': if (ev.player !== b.after.you) sfx('ready'); return;
        case 'combatEnd':
          sfx(ev.won ? 'victory' : 'defeat');
          if (!ev.won) { actor.current = null; setBanner({ key: performance.now(), side: 'lost', turn: 0 }); }
          return fx.wait(ev.won ? 700 : 1700);
        default: return;
      }
    }
  }, [queue, view, put, fxRoot]);

  return { disp, banner, busy: queue.length > 0, foe };
}
