/** Effets visuels du terrain, posés dans un calque DOM et animés par WebAnimations. Chaque méthode est autonome. */
import { circle, explosion, line, p, r1, rand } from '../art/svg.ts';

export interface Point { x: number; y: number }
const NS = 'http://www.w3.org/2000/svg';
/** Couleur de la pointe selon l'obus. */
const TIP: Record<string, string> = { ap: '#d43f12', apcr: '#e8eef0', heat: '#d5822d', he: '#ffc91f', fire: '#ff7a24', mg: '#d43f12' };
const SHELL = '<path d="M-24 -7H4C15 -6.500 23 -3 28 0C23 3 15 6.500 4 7H-24Z" fill="url(#am-brass)"/><path d="M4 -7C15 -6.500 23 -3 28 0C23 3 15 6.500 4 7Z" fill="#d43f12"/><path d="M-24 -7.800h4v15.600h-4z" fill="#8a5f1c"/><path d="M-4 -7v14M0 -7v14" stroke="#6b4512" stroke-width="1.500"/><path d="M-19 -4.200H2" stroke="#fffbe2" stroke-width="1.700" stroke-linecap="round"/>';

export class FxLayer {
  private readonly root: HTMLElement;
  /** Multiplicateur de vitesse courant. */
  speed = 1;
  calm = false;
  private seed = 1;
  constructor(root: HTMLElement) { this.root = root; }

  private add(html: string, cls: string, at: Point): HTMLElement {
    const el = document.createElement('div');
    el.className = `fx ${cls}`;
    el.style.left = `${r1(at.x)}px`; el.style.top = `${r1(at.y)}px`;
    el.innerHTML = html;
    this.root.append(el);
    return el;
  }
  private svg(inner: string, size: number): string { return `<svg xmlns="${NS}" viewBox="${-size} ${-size} ${size * 2} ${size * 2}" width="${size * 2}" height="${size * 2}" style="margin:${-size}px 0 0 ${-size}px;overflow:visible">${inner}</svg>`; }
  private life(el: HTMLElement, frames: Keyframe[], ms: number, easing = 'ease-out'): Promise<void> {
    const a = el.animate(frames, { duration: ms / this.speed, easing, fill: 'forwards' });
    return a.finished.then(() => undefined, () => undefined).then(() => el.remove());
  }
  /** Sans mouvement, les pauses restent presque entières : c'est le temps de lire. */
  wait(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, (this.calm ? ms * 0.8 : ms) / this.speed)); }
  clear(): void { this.root.replaceChildren(); }

  /** Arrêt sur l'impact : tout le terrain se fige un instant. C'est ce qui donne son poids au coup. */
  async freeze(ms: number): Promise<void> {
    if (this.calm) return;
    const held = (this.root.parentElement?.getAnimations({ subtree: true }) ?? []).filter((a) => a.playState === 'running');
    held.forEach((a) => a.pause());
    await new Promise((r) => setTimeout(r, ms / this.speed));
    held.forEach((a) => { if (a.playState === 'paused') a.play(); });
  }
  /** Tank touché : éclair blanc, caisse chassée dans le sens du tir, puis rebond sur les suspensions. */
  hit(el: Element | null | undefined, dir: number, k: number): void {
    if (!el || this.calm) return;
    const ms = (300 + k * 160) / this.speed, d = dir * k;
    el.querySelector('.tank-body')?.animate([{ filter: 'brightness(1.65) saturate(.6)' }, { filter: 'brightness(1.2)', offset: 0.4 }, { filter: 'brightness(1)' }], { duration: 130 / this.speed });
    el.animate([
      { transform: 'none', easing: 'cubic-bezier(.1,.9,.3,1)' },
      { transform: `translate(${r1(17 * d)}px,2px) rotate(${r1(2.6 * d)}deg) scale(${r1(1 - 0.07 * k)},${r1(1 + 0.06 * k)})`, offset: 0.2, easing: 'ease-in-out' },
      { transform: `translate(${r1(-6 * d)}px,0) rotate(${r1(-1.2 * d)}deg) scale(${r1(1 + 0.03 * k)},${r1(1 - 0.03 * k)})`, offset: 0.55, easing: 'ease-in-out' },
      { transform: `translate(${r1(2 * d)}px,0) rotate(${r1(0.4 * d)}deg)`, offset: 0.8, easing: 'ease-out' }, { transform: 'none' },
    ], { duration: ms });
  }
  /** Obus dévié pour de bon : il part en tournoyant hors du terrain. */
  deflect(at: Point, dir: number): void {
    if (this.calm) return;
    const el = this.add(this.svg(`<g transform="scale(.8)">${SHELL}</g>`, 40), 'fx-shell', at), rise = 150 + (this.seed++ % 4) * 34;
    void this.life(el, [{ transform: `rotate(${dir > 0 ? 200 : -20}deg)`, opacity: 1 }, { transform: `translate(${-dir * 150}px,${-rise}px) rotate(${-dir * 640}deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${-dir * 300}px,${-rise * 1.25}px) rotate(${-dir * 1100}deg)`, opacity: 0 }], 620, 'cubic-bezier(.2,.7,.6,1)');
  }
  /** Éclats qui retombent et restent au sol jusqu'à la fin du combat, derrière les tanks. */
  litter(at: Point, ground: number, n: number): void {
    const bed = this.root.parentElement?.querySelector<HTMLElement>('.litter'), box = this.root.getBoundingClientRect();
    if (!bed || !box.width) return;
    const rnd = rand(this.seed++);
    for (let i = 0; i < n; i++) {
      const s = 3 + rnd() * 6, dx = (rnd() - 0.5) * 190, y = ground + rnd() * 26 - 6, tone = ['#93a8b6', '#5c6365', '#2b2521', '#8a7a55', '#c23a0f'][i % 5]!;
      const el = document.createElement('div');
      el.innerHTML = this.svg(p(`M${r1(-s)} ${r1(-s * 0.3)}L${r1(s * 0.4)} ${r1(-s * 0.6)}L${r1(s)} ${r1(s * 0.3)}L${r1(-s * 0.4)} ${r1(s * 0.5)}Z`, tone, 'stroke="#0b2c38" stroke-width=".9"'), 12);
      el.style.cssText = `position:absolute;left:${r1(((at.x + dx) / box.width) * 100)}%;top:${r1((y / box.height) * 100)}%;rotate:${Math.round(rnd() * 360)}deg`;
      bed.append(el);
      if (!this.calm) el.animate([{ transform: `translate(${r1(-dx)}px,${r1(at.y - y)}px)`, easing: 'ease-out' }, { transform: `translate(${r1(-dx * 0.45)}px,${r1(at.y - y - 40 - rnd() * 50)}px)`, offset: 0.4, easing: 'ease-in' }, { transform: 'none', offset: 0.85 }, { transform: 'translateY(-5px)', offset: 0.92 }, { transform: 'none' }], { duration: (520 + rnd() * 260) / this.speed });
    }
    while (bed.childElementCount > 48) bed.firstElementChild?.remove();
  }
  /** Entrée sur le terrain : les tanks roulent jusqu'à leur place et piquent du nez en freinant. */
  driveIn(el: Element | null | undefined, dir: number, delay: number): void {
    if (!el || this.calm) return;
    el.animate([{ transform: `translateX(${-dir * 150}%)`, easing: 'cubic-bezier(.15,.7,.3,1)' }, { transform: `translateX(${dir * 2}%) rotate(${dir * 2.6}deg)`, offset: 0.74, easing: 'ease-in-out' }, { transform: `rotate(${-dir * 1.1}deg)`, offset: 0.88 }, { transform: 'none' }], { duration: 720 / this.speed, delay: delay / this.speed, fill: 'backwards' });
  }

  /** Ligne de tir annoncée avant le départ de l'obus. */
  aimLine(from: Point, to: Point, keep: number): void {
    const dist = Math.hypot(to.x - from.x, to.y - from.y), rot = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
    const line2 = this.add(this.svg(`<g transform="rotate(${r1(rot)})">${line(`M0 0H${r1(dist)}`, '#fff', 8, 'stroke-dasharray="16 9" opacity=".9"')}${line(`M0 0H${r1(dist)}`, '#ff7a24', 5, 'stroke-dasharray="16 9"')}</g>`, 10), 'fx-aim', from);
    const mark = this.add(this.svg('<g fill="none" stroke-linecap="round"><path d="M-30 -14V-30H-14M14 -30H30V-14M30 14V30H14M-14 30H-30V14" stroke="#fff" stroke-width="9"/><path d="M-30 -14V-30H-14M14 -30H30V-14M30 14V30H14M-14 30H-30V14" stroke="#d43f12" stroke-width="5"/></g>', 40), 'fx-lock', to);
    void this.life(line2, [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], keep);
    void this.life(mark, this.calm ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }] : [{ transform: 'scale(2.1)', opacity: 0 }, { transform: 'scale(1)', opacity: 1, offset: 0.35 }, { transform: 'scale(1)', opacity: 1, offset: 0.88 }, { transform: 'scale(.8)', opacity: 0 }], keep);
  }
  /** Projection (colle, gêne, panne) d'un tank vers un autre, en cloche. */
  async toss(from: Point, to: Point, tone: string): Promise<void> {
    if (this.calm) { this.aimLine(from, to, 420); return this.wait(260); }
    const dx = to.x - from.x, dy = to.y - from.y, up = Math.min(120, 40 + Math.abs(dx) * 0.14);
    const el = this.add(this.svg(circle(0, 0, 15, tone, 'stroke="#0b2c38" stroke-width="2.5"') + circle(-5, -5, 4, '#fff', 'opacity=".7"'), 30), 'fx-toss', from);
    const at = (k: number): Keyframe => ({ transform: `translate(${r1(dx * k)}px,${r1(dy * k - up * 4 * k * (1 - k))}px) scale(${r1(0.7 + k * 0.5)})` });
    await this.life(el, [0, 0.2, 0.4, 0.6, 0.8, 1].map(at), 420, 'linear');
    const rnd = rand(this.seed++); let s = '';
    for (let i = 0; i < 9; i++) s += circle(rnd() * 70 - 35, rnd() * 56 - 28, 5 + rnd() * 9, tone, 'stroke="#0b2c38" stroke-width="2"');
    void this.life(this.add(this.svg(s, 60), 'fx-splat', to), [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.35 }, { transform: 'translateY(12px) scale(1.1)', opacity: 0 }], 620);
  }
  /** Tu viens d'encaisser : le bord du terrain rougit et tout tremble. */
  hurt(k: number): void {
    const el = document.createElement('div');
    el.className = 'fx-hurt';
    this.root.append(el);
    void this.life(el, [{ opacity: Math.min(1, 0.55 + k * 0.3) }, { opacity: 0 }], 520 + k * 160);
    this.shake(this.root.parentElement, k);
  }

  /** Vol d'un obus ; résout à l'impact. `slow` : tir ennemi, qu'on doit voir venir. */
  async shell(from: Point, to: Point, big: boolean, flash = true, slow = false, ammo = 'ap'): Promise<void> {
    if (this.calm) { this.aimLine(from, to, 420); return this.wait(260); }
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy), rot = (Math.atan2(dy, dx) * 180) / Math.PI, k = (big ? 1.25 : 0.9) * (slow ? 1.45 : 1);
    const trace = this.add(this.svg(`<g transform="rotate(${r1(rot)})">${line(`M0 0H${r1(dist)}`, '#f3f8f5', 6, 'stroke-dasharray="11 6"')}${line(`M0 0H${r1(dist)}`, '#d43f12', 3.6, 'stroke-dasharray="11 6"')}</g>`, 10), 'fx-trace', from);
    void this.life(trace, [{ opacity: 0.95 }, { opacity: 0.95, offset: 0.55 }, { opacity: 0 }], 760);
    if (flash) {
      void this.life(this.add(this.svg(explosion(0, 0, big ? 34 : 24, this.seed++), 60), 'fx-flash', from), [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.4 }, { transform: 'scale(1.3)', opacity: 0 }], 240);
      const rnd = rand(this.seed++);
      let puff = ''; for (let i = 0; i < 6; i++) puff += circle(rnd() * 26 - 6, rnd() * 18 - 12, 5 + rnd() * 8, '#efece2', 'opacity=".75"');
      void this.life(this.add(this.svg(puff, 50), 'fx-smoke', from), [{ transform: 'scale(.5)', opacity: 0.9 }, { transform: 'translate(8px,-22px) scale(1.7)', opacity: 0 }], 900);
    }
    const el = this.add(this.svg(`<g transform="rotate(${r1(rot)}) scale(${k})">${ammo === 'fire' ? '<path d="M-22 0C-46 -16 -58 -4 -84 -9C-66 0 -66 6 -84 11C-58 6 -46 16 -22 0Z" fill="#ff7a24" stroke="#ffc91f" stroke-width="3"/>' : ''}${SHELL.replaceAll('#d43f12', TIP[ammo] ?? '#d43f12')}</g>`, 40), 'fx-shell', from);
    await this.life(el, [{ transform: 'translate(0,0)' }, { transform: `translate(${r1(dx)}px,${r1(dy)}px)` }], slow ? Math.min(520, 240 + dist * 0.4) : Math.min(360, 120 + dist * 0.42), 'cubic-bezier(.4,0,.9,.9)');
  }
  /** Petit obus d'une rafale : trait lumineux, sans fumée ni pause. */
  async tracer(from: Point, to: Point): Promise<void> {
    if (this.calm) return this.wait(30);
    const dx = to.x - from.x, dy = to.y - from.y, rot = (Math.atan2(dy, dx) * 180) / Math.PI;
    void this.life(this.add(this.svg(explosion(0, 0, 13, this.seed++), 30), 'fx-flash', from), [{ transform: 'scale(.4)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 0 }], 110);
    const el = this.add(this.svg(`<g transform="rotate(${r1(rot)})">${line('M-26 0H4', '#0b2c38', 8, 'stroke-linecap="round"')}${line('M-26 0H4', '#ffc91f', 4.5, 'stroke-linecap="round"')}${line('M-8 0H4', '#fff', 3, 'stroke-linecap="round"')}</g>`, 40), 'fx-shell', from);
    await this.life(el, [{ transform: 'none' }, { transform: `translate(${r1(dx)}px,${r1(dy)}px)` }], Math.min(190, 70 + Math.hypot(dx, dy) * 0.2), 'linear');
  }
  /** Impact d'un petit obus : une étincelle, rien de plus. */
  ping(at: Point, through: boolean): void {
    if (this.calm) return;
    const rnd = rand(this.seed++); let s = '';
    for (let i = 0; i < 6; i++) { const a = rnd() * Math.PI * 2, l = 8 + rnd() * 14; s += line(`M0 0L${r1(Math.cos(a) * l)} ${r1(Math.sin(a) * l)}`, through ? '#ff7a24' : '#ffd061', 2.4, 'stroke-linecap="round"'); }
    void this.life(this.add(this.svg(s, 30), 'fx-spark', { x: at.x + (rnd() - 0.5) * 34, y: at.y + (rnd() - 0.5) * 30 }), [{ transform: 'scale(.5)', opacity: 1 }, { transform: 'scale(1.3)', opacity: 0 }], 200);
  }
  pierce(at: Point, big: boolean): void {
    const rnd = rand(this.seed++), n = big ? 16 : 11, burst = this.add(this.svg(explosion(0, 0, big ? 62 : 44, this.seed++) + circle(0, 0, big ? 12 : 9, '#14100c'), 90), 'fx-burst', at);
    if (this.calm) { void this.life(burst, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 460); return; }
    void this.life(burst, [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.3 }, { transform: 'scale(1)', opacity: 0 }], 460);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, d = 46 + rnd() * 80, s = 4 + rnd() * 8, tone = ['#93a8b6', '#5c6365', '#c9cecf', '#d43f12', '#8a7a55'][i % 5] ?? '#93a8b6';
      void this.life(this.add(this.svg(p(`M${r1(-s)} ${r1(-s * 0.4)}L${r1(s * 0.5)} ${r1(-s)}L${r1(s)} ${r1(s * 0.6)}L${r1(-s * 0.3)} ${r1(s)}Z`, tone, 'stroke="#0b2c38" stroke-width=".8"'), 16), 'fx-bit', at),
        [{ transform: 'translate(0,0) rotate(0)', opacity: 1 }, { transform: `translate(${r1(Math.cos(a) * d)}px,${r1(Math.sin(a) * d - 30)}px) rotate(${r1(rnd() * 500)}deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${r1(Math.cos(a) * d * 1.2)}px,${r1(Math.sin(a) * d + 40)}px) rotate(${r1(rnd() * 700)}deg)`, opacity: 0 }], 620 + rnd() * 200);
    }
  }
  ricochet(at: Point): void {
    if (this.calm) return;
    const rnd = rand(this.seed++); let s = '';
    for (let i = 0; i < 16; i++) { const a = rnd() * Math.PI * 2, d = 8 + rnd() * 12, l = 14 + rnd() * 34; s += line(`M${r1(Math.cos(a) * d)} ${r1(Math.sin(a) * d)}L${r1(Math.cos(a) * (d + l))} ${r1(Math.sin(a) * (d + l))}`, i % 3 ? '#ffd061' : '#fff', 1.5 + rnd() * 2, 'stroke-linecap="round"'); }
    void this.life(this.add(this.svg(s + explosion(0, 0, 18, this.seed++), 80), 'fx-spark', at), [{ transform: 'scale(.25) rotate(0)', opacity: 1 }, { transform: 'scale(1.15) rotate(12deg)', opacity: 0 }], 380);
  }
  /** Étiquette de notice : RICOCHET ou PERFORATION, avec le détail du jet. */
  callout(kind: 'pierce' | 'ricochet', at: Point, title: string, detail: string, keep: number): void {
    const bounds = this.root.getBoundingClientRect(), half = Math.min(92, bounds.width * 0.21);
    const x = Math.min(bounds.width - half - 4, Math.max(half + 4, at.x)), y = Math.max(34, at.y - 78);
    const el = this.add(`<div class="callout callout-${kind}"><b></b><span></span></div>`, 'fx-callout', { x, y });
    el.querySelector('b')!.textContent = title; el.querySelector('span')!.textContent = detail;
    this.root.querySelectorAll('.fx-callout').forEach((o) => { if (o !== el && Math.abs(parseFloat((o as HTMLElement).style.left) - x) < 150) o.remove(); });
    void this.life(el, this.calm ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }] : [{ transform: 'translateY(10px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1, offset: 0.12 }, { transform: 'none', opacity: 1, offset: 0.82 }, { transform: 'translateY(-8px)', opacity: 0 }], keep);
  }
  number(at: Point, text: string, cls: string): void {
    const el = this.add('<b></b>', `fx-num ${cls}`, { x: at.x + ((this.seed++ % 5) - 2) * 9, y: at.y });
    el.firstElementChild!.textContent = text;
    void this.life(el, this.calm ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'translateY(0) scale(.6)', opacity: 0 }, { transform: 'translateY(-14px) scale(1.25)', opacity: 1, offset: 0.16 }, { transform: 'translateY(-26px) scale(1)', opacity: 1, offset: 0.65 }, { transform: 'translateY(-46px)', opacity: 0 }], 1050);
  }
  /** Total d'une rafale : le même nombre grossit à chaque petit obus. */
  tally(key: string, at: Point, text: string): void {
    this.root.querySelectorAll('.fx-tally').forEach((n) => { if ((n as HTMLElement).dataset.of === key) n.remove(); });
    const el = this.add('<b></b>', 'fx-num fx-dmg fx-tally', { x: at.x, y: at.y - 14 });
    el.dataset.of = key; el.firstElementChild!.textContent = text;
    void this.life(el, this.calm ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: 'scale(1.35)', opacity: 1 }, { transform: 'scale(1.05)', opacity: 1, offset: 0.12 }, { transform: 'none', opacity: 1, offset: 0.7 }, { transform: 'translateY(-26px)', opacity: 0 }], 1000);
  }
  /** Petit recul à chaque obus d'une rafale. */
  nudge(el: Element | null | undefined, dir: number): void {
    if (!el || this.calm) return;
    el.animate([{ transform: 'none' }, { transform: `translateX(${-4 * dir}px)`, offset: 0.3 }, { transform: 'none' }], { duration: 90 / this.speed });
  }
  death(at: Point): void {
    this.pierce(at, true);
    if (this.calm) return;
    const rnd = rand(this.seed++); let s = '';
    for (let i = 0; i < 9; i++) s += circle(rnd() * 90 - 45, rnd() * 50 - 25, 14 + rnd() * 20, i % 2 ? '#4a443c' : '#6b645a', 'opacity=".7"');
    void this.life(this.add(this.svg(s, 90), 'fx-smoke', at), [{ transform: 'scale(.4)', opacity: 0.95 }, { transform: 'translateY(-70px) scale(1.9)', opacity: 0 }], 1300);
  }
  shake(el: Element | null | undefined, k = 1): void {
    if (!el || this.calm) return;
    el.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${6 * k}px,${-2 * k}px) rotate(${0.8 * k}deg)` }, { transform: `translate(${-5 * k}px,${2 * k}px) rotate(${-0.6 * k}deg)` }, { transform: `translate(${3 * k}px,0)` }, { transform: 'translate(0,0)' }], { duration: 260 / this.speed });
  }
  recoil(el: Element | null | undefined, dir: number): void {
    if (!el || this.calm) return;
    el.animate([
      { transform: 'none', easing: 'cubic-bezier(.1,.9,.3,1)' }, { transform: `translateX(${-16 * dir}px) rotate(${-2.6 * dir}deg)`, offset: 0.18, easing: 'ease-in-out' },
      { transform: `translateX(${4 * dir}px) rotate(${0.9 * dir}deg)`, offset: 0.58, easing: 'ease-in-out' }, { transform: `translateX(${-1 * dir}px) rotate(${-0.3 * dir}deg)`, offset: 0.8 }, { transform: 'none' },
    ], { duration: 460 / this.speed });
  }
}
