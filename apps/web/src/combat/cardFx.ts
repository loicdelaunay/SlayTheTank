/** Mouvements des cartes : la pioche distribue, la main lâche, la défausse avale. Des copies volent, les vraies cartes restent à React. */
import { sfx } from '../audio/audio.ts';
import { motionReduced, useSettings } from '../store/settings.ts';
import type { Point } from './fx.ts';

/** Où finit une carte qui quitte la main. */
export type Fate = 'discard' | 'exhaust' | 'power';
/** Copie d'une carte et sa place à l'écran (centre, largeur, inclinaison). */
export interface Snap { card: HTMLElement; x: number; y: number; w: number; h: number; turn: number }

const PILE: Record<'draw' | Fate, string> = { draw: '.pile-draw svg', discard: '.pile-discard svg', exhaust: '.exhaust-btn', power: '.unit-player .unit-hit' };
const speed = (): number => useSettings.getState().speed;
const centre = (el: Element | null): Point | null => { const r = el?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
const angleOf = (el: Element): number => { const m = new DOMMatrixReadOnly(getComputedStyle(el).transform); return (Math.atan2(m.b, m.a) * 180) / Math.PI; };

export function snapCard(uid: string): Snap | null {
  const btn = document.querySelector<HTMLElement>(`.hand [data-card="${CSS.escape(uid)}"]`), card = btn?.querySelector<HTMLElement>('.card'), at = centre(card ?? null);
  if (!btn || !card || !at) return null;
  const lean = parseFloat(getComputedStyle(btn).rotate) || 0, slot = btn.closest('.slot');
  return { card: card.cloneNode(true) as HTMLElement, ...at, w: card.offsetWidth, h: card.offsetHeight, turn: (slot ? angleOf(slot) : 0) + lean };
}

/** Carte lâchée à l'instant : elle partira de là où le doigt l'a laissée, pas de sa place en main. */
let held: { uid: string; snap: Snap; at: number } | null = null;
export const holdSnap = (uid: string): void => { const snap = snapCard(uid); held = snap && { uid, snap, at: performance.now() }; };
/** Cartes dont l'envol est déjà montré : leur départ de la main n'en déclenche pas un second. */
const flown = new Set<string>();
export const hasFlown = (uid: string): boolean => flown.has(uid);

function bump(el: Element | null): void { el?.animate([{ scale: '1' }, { scale: '1.16', offset: 0.35 }, { scale: '.96', offset: 0.7 }, { scale: '1' }], { duration: 260, easing: 'ease-out' }); }

/** Fait voler une copie jusqu'à sa pile, en passant par `via` quand elle vient d'être jouée. */
export async function flyCard(snap: Snap, fate: Fate, via: Point | null = null, delay = 0): Promise<void> {
  const host = document.querySelector('.flights'), to = centre(document.querySelector(PILE[fate])) ?? centre(document.querySelector(PILE.discard));
  if (!host || motionReduced()) return;
  const el = document.createElement('div'), { card, x, y, w, h, turn } = snap;
  el.className = `fly fly-${fate}`;
  card.style.setProperty('--cw', `${w}px`);
  card.style.margin = `${-h / 2}px 0 0 ${-w / 2}px`;
  el.style.left = `${x}px`; el.style.top = `${y}px`;
  el.append(card);
  host.append(el);
  const end = to ? { x: to.x - x, y: to.y - y } : { x: 0, y: 120 }, small = Math.min(0.42, 46 / w);
  const start: Keyframe = { transform: `rotate(${turn}deg)`, easing: 'cubic-bezier(.15,.9,.3,1)' }, frames: Keyframe[] = [start];
  let ms = 330;
  if (via) {
    // Elle bondit vers sa cible, marque un temps très court, puis file.
    const dx = (via.x - x) * 0.42, dy = (via.y - y) * 0.5, lean = Math.max(-16, Math.min(16, dx / 14));
    frames.push({ transform: `translate(${dx}px,${dy}px) rotate(${lean}deg) scale(.86)`, offset: 0.3, easing: 'ease-in-out' }, { transform: `translate(${dx * 1.05}px,${dy * 1.05}px) rotate(${lean * 0.6}deg) scale(.82)`, offset: 0.46, easing: 'cubic-bezier(.55,0,.85,.5)' });
    ms = 520;
  }
  if (fate === 'exhaust') { const last = frames.at(-1)!.transform as string; frames.push({ transform: `${last} scale(1.08)`, opacity: 0, filter: 'brightness(2.4) sepia(1) saturate(4)' }); if (!via) start.filter = 'none'; }
  else frames.push({ transform: `translate(${end.x}px,${end.y}px) rotate(${fate === 'power' ? 0 : turn + 150}deg) scale(${fate === 'power' ? 0.1 : small})`, opacity: fate === 'power' ? 0 : 0.85 });
  await el.animate(frames, { duration: ms / speed(), delay: delay / speed(), fill: 'both' }).finished.catch(() => undefined);
  el.remove();
  if (fate !== 'exhaust' && delay === 0) bump(document.querySelector(PILE[fate]));
}

/** La carte part dès le geste, sans attendre la réponse du serveur. */
export function playCard(uid: string, fate: Fate, via: Point | null): void {
  const snap = held?.uid === uid && performance.now() - held.at < 250 ? held.snap : snapCard(uid);
  held = null;
  flown.add(uid);
  setTimeout(() => flown.delete(uid), 1500);
  if (snap) void flyCard(snap, fate, via);
}
/** Le serveur a refusé : la carte pourra revenir, puis repartir. */
export const landCard = (uid: string): void => { flown.delete(uid); };

/** Distribue les cartes qui viennent d'entrer en main, une à une, depuis la pioche. */
export function dealCards(uids: readonly string[]): void {
  const from = centre(document.querySelector(PILE.draw));
  if (!from || motionReduced()) return;
  uids.forEach((uid, i) => {
    const btn = document.querySelector<HTMLElement>(`.hand [data-card="${CSS.escape(uid)}"]`), at = centre(btn);
    if (!btn || !at) return;
    const delay = (i * 62) / speed();
    btn.animate([
      { translate: `${from.x - at.x}px ${from.y - at.y}px`, scale: '.24', rotate: '-38deg', opacity: 0, easing: 'cubic-bezier(.2,.75,.35,1)' },
      { opacity: 1, offset: 0.12 },
      { translate: '0 -12px', scale: '1.05', rotate: '2deg', offset: 0.72, easing: 'ease-in-out' },
      { translate: '0 0', scale: '1', rotate: '0deg' },
    ], { duration: 400 / speed(), delay, fill: 'backwards' });
    setTimeout(() => sfx('deal'), delay + 40);
  });
}

/**
 * Carte tenue : elle rattrape le pointeur avec un peu de retard et penche dans le sens du geste.
 * `drop` la rend à la main, avec un rebond si elle n'a pas été jouée.
 */
export class Carry {
  private readonly el: HTMLElement;
  private to = { x: 0, y: 0 };
  private at = { x: 0, y: 0 };
  private lean = 0;
  private raf = 0;
  private last = 0;
  constructor(el: HTMLElement) { this.el = el; el.getAnimations().forEach((a) => a.cancel()); }
  move(x: number, y: number): void {
    this.to = { x, y };
    if (motionReduced()) { this.el.style.translate = `${x}px ${y}px`; return; }
    if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.step); }
  }
  private step = (now: number): void => {
    const dt = Math.min(48, now - this.last) / 1000, k = 1 - Math.exp(-26 * dt), vx = this.to.x - this.at.x;
    this.last = now;
    this.at.x += vx * k; this.at.y += (this.to.y - this.at.y) * k;
    this.lean += (Math.max(-20, Math.min(20, vx * 0.42)) - this.lean) * (1 - Math.exp(-14 * dt));
    this.el.style.translate = `${this.at.x.toFixed(1)}px ${this.at.y.toFixed(1)}px`;
    this.el.style.rotate = `${this.lean.toFixed(2)}deg`;
    this.raf = requestAnimationFrame(this.step);
  };
  drop(): void {
    cancelAnimationFrame(this.raf); this.raf = 0;
    const { translate, rotate } = this.el.style;
    this.el.style.translate = ''; this.el.style.rotate = '';
    if (!motionReduced() && translate) this.el.animate([{ translate, rotate: rotate || '0deg' }, { translate: '0 0', rotate: '0deg' }], { duration: 340, easing: 'cubic-bezier(.25,1.45,.45,1)' });
  }
}
