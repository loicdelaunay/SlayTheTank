import { CARDS, type TankLook } from '@angle-mort/engine';
import { ArtDefs } from '../art/defs.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { Card } from '../ui/Card.tsx';

const HULLS: TankLook['hull'][] = ['light', 'boxy', 'sloped', 'long', 'bunker', 'halftrack', 'cart', 'legs', 'train'];
const TURRETS: TankLook['turret'][] = ['none', 'dome', 'box', 'cone', 'wide', 'tower', 'twin', 'casemate', 'crane', 'dish', 'silo'];
const GUNS: TankLook['gun'][] = ['none', 'short', 'long', 'huge', 'twin', 'rockets', 'mortar', 'flame', 'autocannon', 'drill', 'claw'];
const CAMO: NonNullable<TankLook['camo']>[] = ['none', 'stripes', 'blotch', 'splinter', 'bare', 'primer', 'rust'];
const EXTRAS: NonNullable<TankLook['extras']> = ['antenna', 'jerrycans', 'skirts', 'flag', 'spikes', 'chimney', 'tarp', 'plow', 'tools', 'lights', 'putty', 'sprue'];
const PAINTS: [string, string][] = [['#bd9449', '#6e5a2c'], ['#5f7687', '#c9d3da'], ['#b8543a', '#f0c38a'], ['#5b7a3a', '#2e3d22'], ['#8a6a45', '#d9361e'], ['#c9a227', '#2b5c86'], ['#6f5a7d', '#d8b04a']];

/** Toutes les cartes, grises et peintes, à la largeur voulue : ?demo=cards&cw=150 (développement). */
export function CardSheet({ cw }: { cw: number }) {
  return (
    <div style={{ background: '#2a6f5b', padding: 16, display: 'flex', flexWrap: 'wrap', gap: 14 }}>
      <ArtDefs />
      {Object.values(CARDS).flatMap((c) => (c.up ? [false, true] : [false]).map((up) => <div key={`${c.id}${up}`} data-variant={`${c.id}${up ? '+' : ''}`}><Card card={{ id: c.id, up }} style={{ '--cw': `${cw}px` } as React.CSSProperties} /></div>))}
    </div>
  );
}
/** Planche de contrôle des silhouettes (développement). */
export function Gallery() {
  const looks: TankLook[] = Array.from({ length: 33 }, (_, i) => ({
    size: 'l', hull: HULLS[i % 9]!, turret: TURRETS[(i * 4 + 1) % 11]!, gun: GUNS[(i * 3 + 2) % 11]!, paint: PAINTS[i % 7]![0], accent: PAINTS[i % 7]![1],
    camo: CAMO[i % 7]!, extras: [EXTRAS[i % 12]!, EXTRAS[(i * 5 + 3) % 12]!],
  }));
  return (
    <div style={{ background: '#2a6f5b', padding: 12, display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 6 }}>
      <ArtDefs />
      {looks.map((l, i) => <div key={i} style={{ position: 'relative' }}><TankSprite look={l} asset={`enemy/x${i}`} ground flip={i % 2 === 1} /><small style={{ color: '#fff', font: '11px sans-serif' }}>{l.hull} {l.turret} {l.gun} {l.camo} {l.extras?.join(' ')}</small></div>)}
    </div>
  );
}
