/** Effets visuels du terrain, posés dans un calque DOM et animés par WebAnimations. Chaque méthode est autonome. */
import { circle, explosion, line, p, r1, rand } from '../art/svg.ts';

export interface Point { x: number; y: number }
const NS = 'http://www.w3.org/2000/svg';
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
  wait(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, (this.calm ? ms * 0.45 : ms) / this.speed)); }
  clear(): void { this.root.replaceChildren(); }

  /** Vol d'un obus ; résout à l'impact. */
  async shell(from: Point, to: Point, big: boolean, flash = true): Promise<void> {
    if (this.calm) return this.wait(140);
    const dx = to.x - from.x, dy = to.y - from.y, dist = Math.hypot(dx, dy), rot = (Math.atan2(dy, dx) * 180) / Math.PI, k = big ? 1.25 : 0.9;
    const trace = this.add(this.svg(`<g transform="rotate(${r1(rot)})">${line(`M0 0H${r1(dist)}`, '#f3f8f5', 6, 'stroke-dasharray="11 6"')}${line(`M0 0H${r1(dist)}`, '#d43f12', 3.6, 'stroke-dasharray="11 6"')}</g>`, 10), 'fx-trace', from);
    void this.life(trace, [{ opacity: 0.95 }, { opacity: 0.95, offset: 0.55 }, { opacity: 0 }], 760);
    if (flash) {
      void this.life(this.add(this.svg(explosion(0, 0, big ? 34 : 24, this.seed++), 60), 'fx-flash', from), [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.4 }, { transform: 'scale(1.3)', opacity: 0 }], 240);
      const rnd = rand(this.seed++);
      let puff = ''; for (let i = 0; i < 6; i++) puff += circle(rnd() * 26 - 6, rnd() * 18 - 12, 5 + rnd() * 8, '#efece2', 'opacity=".75"');
      void this.life(this.add(this.svg(puff, 50), 'fx-smoke', from), [{ transform: 'scale(.5)', opacity: 0.9 }, { transform: 'translate(8px,-22px) scale(1.7)', opacity: 0 }], 900);
    }
    const el = this.add(this.svg(`<g transform="rotate(${r1(rot)}) scale(${k})">${SHELL}</g>`, 40), 'fx-shell', from);
    await this.life(el, [{ transform: 'translate(0,0)' }, { transform: `translate(${r1(dx)}px,${r1(dy)}px)` }], Math.min(360, 120 + dist * 0.42), 'cubic-bezier(.4,0,.9,.9)');
  }
  pierce(at: Point, big: boolean): void {
    if (this.calm) return;
    const rnd = rand(this.seed++), n = big ? 16 : 11;
    void this.life(this.add(this.svg(explosion(0, 0, big ? 62 : 44, this.seed++) + circle(0, 0, big ? 12 : 9, '#14100c'), 90), 'fx-burst', at), [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(1.1)', opacity: 1, offset: 0.3 }, { transform: 'scale(1)', opacity: 0 }], 460);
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
    el.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-9 * dir}px) rotate(${-1.4 * dir}deg)`, offset: 0.2 }, { transform: 'translateX(0)' }], { duration: 300 / this.speed, easing: 'ease-out' });
  }
}
