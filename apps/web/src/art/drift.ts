/** Léger effet de profondeur : le décor suit la souris avec retard, à l'opposé du premier plan. Une seule boucle pour toute la page, arrêtée dès que rien ne bouge. */
import { motionReduced } from '../store/settings.ts';

let to = { x: 0, y: 0 }, at = { x: 0, y: 0 }, raf = 0;
const step = (): void => {
  at.x += (to.x - at.x) * 0.07; at.y += (to.y - at.y) * 0.07;
  const root = document.documentElement.style, still = Math.abs(to.x - at.x) + Math.abs(to.y - at.y) < 0.004;
  root.setProperty('--dx', at.x.toFixed(3)); root.setProperty('--dy', at.y.toFixed(3));
  raf = still ? 0 : requestAnimationFrame(step);
};
let on = false;
export function startDrift(): void {
  if (on || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  on = true;
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    to = motionReduced() ? { x: 0, y: 0 } : { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
}
