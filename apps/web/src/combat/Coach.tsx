import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { tipsSeen, useSettings } from '../store/settings.ts';
import { Btn } from '../ui/kit.tsx';
import type { Rect } from './chips.ts';
import { nextTip, placeBubble, TIPS, type CoachScene, type Tip, type TipId } from './coach.ts';

/** Une bulle affichée assez longtemps compte comme lue, même sans « Compris ». */
const READ_MS = 2500;

/** Aide du premier combat. Ne bloque jamais le jeu : on peut tirer, choisir ou finir son tour sans y toucher. */
export function Coach({ scene, player, nameOf, threat, stage, plates }: { scene: CoachScene; player: string; nameOf: (unit: string) => string; threat: number; stage: HTMLElement | null; plates: () => Rect[] }) {
  const { t } = useI18n();
  const seen = useSettings((s) => tipsSeen(s, player)), set = useSettings((s) => s.set);
  // À la souris, aller cliquer « Compris » fait quitter la cible : la bulle de visée reste tant que la carte est choisie.
  const now = nextTip(scene, seen), held = useRef<Tip | null>(null);
  if (now) held.current = now;
  else if (!scene.aiming || !held.current?.segment || seen.includes(held.current.id)) held.current = null;
  const tip = now ?? held.current, box = useRef<HTMLDivElement>(null), since = useRef(0);
  const [pos, setPos] = useState<{ x: number; y: number; on: Rect } | null>(null);
  const read = (id: TipId): void => { const s = useSettings.getState(), old = tipsSeen(s, player); if (!old.includes(id)) s.set({ tipsSeen: { ...s.tipsSeen, [player]: [...old, id] } }); };
  const id = tip?.id;
  useEffect(() => {
    if (!id) return;
    since.current = performance.now();
    return () => { if (performance.now() - since.current > READ_MS) read(id); };
  }, [id]);

  const at = !tip ? '' : tip.id === 'pierce' ? '.chip[data-why="aimed"]' : tip.id === 'bounce' ? '.chip[data-why="bounce"]' : tip.id === 'wear' ? `[data-unit="${CSS.escape(tip.unit!)}"] .armor-pair` : tip.id === 'intent' ? `[data-unit="${CSS.escape(tip.unit!)}"] .intent` : `[data-unit="${CSS.escape(`p:${player}`)}"] .plate`;
  useLayoutEffect(() => {
    if (!at || !stage) return;
    const place = (): void => {
      const target = stage.querySelector(at)?.getBoundingClientRect(), el = box.current, o = stage.getBoundingClientRect();
      if (!target || !el) return;
      const rel = (r: DOMRect): Rect => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
      const others = [...document.querySelectorAll('.chip, .slot.hot .card, .slot-play, .traj-sum')].map((e) => rel(e.getBoundingClientRect()));
      // Le cœur des tanks ennemis reste dégagé : on doit pouvoir les viser sans fermer la bulle.
      for (const e of stage.querySelectorAll('.unit-enemy .unit-hit')) { const r = rel(e.getBoundingClientRect()); others.push({ x: r.x + r.w * 0.25, y: r.y + r.h * 0.25, w: r.w * 0.5, h: r.h * 0.6 }); }
      const on = rel(target);
      setPos({ on, ...placeBubble(on, { w: el.offsetWidth, h: el.offsetHeight }, { w: stage.clientWidth, h: stage.clientHeight }, [...plates(), ...others]) });
    };
    place();
    const later = setTimeout(place, 420); // les tanks glissent encore vers leur place
    addEventListener('resize', place);
    return () => { clearTimeout(later); removeEventListener('resize', place); };
  }, [at, stage, scene, plates]);

  if (!tip) return null;
  const s = tip.segment, shot = tip.id === 'intent' ? tip.unit : undefined;
  const text = tip.id === 'pierce' && s ? t('coach.pierce', { n: s.chance, pen: s.pen, armor: s.armor })
    : tip.id === 'bounce' && s ? t('coach.bounce', { name: nameOf(s.to), armor: s.armor, dmg: s.dmg })
      : tip.id === 'wear' ? t('coach.wear', { name: nameOf(tip.unit!) })
        : shot ? t('coach.intent', { name: nameOf(shot) }) : t('coach.plating', { n: threat });
  return <>
    {pos && <span className="coach-mark" aria-hidden="true" style={{ left: pos.on.x - 5, top: pos.on.y - 5, width: pos.on.w + 10, height: pos.on.h + 10 }} />}
    <div className="coach sheet" ref={box} role="status" style={pos ? { left: pos.x, top: pos.y } : { visibility: 'hidden' }}>
      <p>{text}</p>
      <div><small>{t('coach.count', { n: TIPS.filter((x) => seen.includes(x)).length + 1, max: TIPS.length })}</small><Btn small kind="plain" onClick={() => set({ tips: false })}>{t('coach.stop')}</Btn><Btn small kind="red" onClick={() => read(tip.id)}>{t('coach.ok')}</Btn></div>
    </div>
  </>;
}
