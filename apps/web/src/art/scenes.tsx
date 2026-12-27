import { memo, useEffect, useMemo, type CSSProperties } from 'react';
import { startDrift } from './drift.ts';
import { assetImage } from './manifest.ts';
import { circle, g, line, p, pick, r1, rand, shade } from './svg.ts';

export type SceneKind = 'combat' | 'map' | 'shop' | 'rest' | 'event' | 'treasure' | 'reward' | 'title';

const W = 1280, H = 720, HORIZON = 300;

/** Pile de boîtes de maquettes floues sur une étagère. */
const boxes = (x0: number, x1: number, y: number, seed: string, hmax: number): string => {
  const rnd = rand(seed); let s = '', x = x0;
  while (x < x1) {
    const w = 60 + rnd() * 70, n = 1 + Math.floor(rnd() * 4), bh = 20 + rnd() * 14;
    for (let i = 0; i < n && (i + 1) * bh < hmax; i++) {
      const c = pick(['#8e2f26', '#53663f', '#e6e0d0', '#b8382a', '#3d4d5c', '#c9973a', '#2c5f7d'], Math.floor(rnd() * 7)), dx = rnd() * 8 - 4;
      s += p(`M${r1(x + dx)} ${r1(y - (i + 1) * bh)}h${r1(w)}v${r1(bh - 1.5)}h-${r1(w)}z`, c) + p(`M${r1(x + dx + 6)} ${r1(y - (i + 1) * bh + 4)}h${r1(w * 0.42)}v${r1(bh - 10)}h-${r1(w * 0.42)}z`, shade(c, 0.55));
    }
    x += w + 8 + rnd() * 26;
  }
  return s;
};
const floorGrid = (color: string, stroke: string, opacity: number): string => {
  let s = `<rect x="-40" y="${HORIZON}" width="${W + 80}" height="${H - HORIZON + 40}" fill="url(#${color})"/>`, d = '';
  for (let i = 0; i < 11; i++) { const y = HORIZON + 8 + (i * i * 3.4) + i * 7; d += `M-40 ${r1(y)}H${W + 40}`; }
  for (let i = -14; i <= 14; i++) d += `M${r1(W / 2 + i * 62)} ${HORIZON}L${r1(W / 2 + i * 190)} ${H + 40}`;
  return s + line(d, stroke, 1.1, `opacity="${opacity}"`);
};
/** Touffes de lichen de décor. */
const lichen = (x: number, y: number, r: number, seed: number): string => {
  const rnd = rand(seed); let s = `<ellipse cx="${x}" cy="${y + r * 0.5}" rx="${r * 1.2}" ry="${r * 0.3}" fill="#000" opacity=".35"/>`;
  for (let i = 0; i < 16; i++) s += circle(x + (rnd() - 0.5) * r * 2, y + (rnd() - 0.6) * r, r * (0.16 + rnd() * 0.26), pick(['#5d6b30', '#7c8b3e', '#94a052', '#46521f'], i));
  return s;
};
/** Ruine en carton plume, façade découpée au cutter. */
const ruin = (x: number, y: number, k: number, face: string, light: string): string =>
  g(p('M0 0V-190L14 -196L22 -226L40 -222L52 -252L74 -246L84 -268L104 -256L118 -230L134 -228L142 -196L160 -190V0Z', shade(face, -0.45), 'transform="translate(8 3)"') + p('M0 0V-190L14 -196L22 -226L40 -222L52 -252L74 -246L84 -268L104 -256L118 -230L134 -228L142 -196L160 -190V0Z', face) + p('M0 -108H160V-101H0Z', shade(face, -0.3)) +
    [[24, -176], [92, -176], [24, -82], [92, -82]].map(([wx, wy]) => p(`M${wx} ${wy}h38v50h-38z`, light) + line(`M${wx! + 19} ${wy}v50M${wx} ${wy! + 25}h38`, shade(face, -0.5), 4) + p(`M${wx! - 4} ${wy! + 50}h46v6h-46z`, shade(face, 0.25))).join('') +
    p('M0 -26H22V0H0ZM14 -46H36V-26H14Z', '#a5432e') + line('M0 -13H22M11 -26V-13M14 -36H36', '#d99a86', 1.6) + line('M104 -210L190 -236M118 -150L206 -182M60 -240L96 -300', '#b58a52', 6, 'stroke-linecap="round"') + line('M2 -190V0M4 -188L14 -194', shade(face, 0.4), 2), `class="scene-ruin" transform="translate(${x} ${y}) scale(${k})"`);

const DEFS = `<defs>
<linearGradient id="mat1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f7561"/><stop offset=".3" stop-color="#2a6f5b"/><stop offset="1" stop-color="#123c31"/></linearGradient>
<linearGradient id="mat2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6238"/><stop offset=".35" stop-color="#6f4b29"/><stop offset="1" stop-color="#2f1d10"/></linearGradient>
<linearGradient id="mat3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6e2a35"/><stop offset=".4" stop-color="#571f2b"/><stop offset="1" stop-color="#250b13"/></linearGradient>
<linearGradient id="wall1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1d3034"/><stop offset=".4" stop-color="#2b2f2c"/><stop offset=".75" stop-color="#4a2f1c"/><stop offset="1" stop-color="#2a1a10"/></linearGradient>
<linearGradient id="wall2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14161f"/><stop offset="1" stop-color="#3b2a20"/></linearGradient>
<linearGradient id="wall3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1626"/><stop offset="1" stop-color="#2c2338"/></linearGradient>
<radialGradient id="lamp" cx=".29" cy=".2" r=".6"><stop offset="0" stop-color="#ffe2a6" stop-opacity=".7"/><stop offset=".35" stop-color="#ffc56b" stop-opacity=".2"/><stop offset="1" stop-color="#ffb650" stop-opacity="0"/></radialGradient>
<radialGradient id="moon" cx=".72" cy=".16" r=".62"><stop offset="0" stop-color="#bcd8f2" stop-opacity=".62"/><stop offset=".4" stop-color="#6f93bd" stop-opacity=".16"/><stop offset="1" stop-color="#6f93bd" stop-opacity="0"/></radialGradient>
<radialGradient id="spot" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff2d0" stop-opacity=".55"/><stop offset="1" stop-color="#fff2d0" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" cx=".5" cy=".42" r=".78"><stop offset=".5" stop-color="#0c0704" stop-opacity="0"/><stop offset="1" stop-color="#0c0704" stop-opacity=".8"/></radialGradient>
</defs>`;

function workbench(): string {
  return `<rect width="${W}" height="${H}" fill="url(#wall1)"/>` +
    g(p(`M-20 150h1320v12H-20z`, '#8a5f38') + p('M-20 162h1320v18H-20z', '#150d08', 'opacity=".6"') + boxes(430, 1290, 150, 'shelf-a', 130) + boxes(-10, 160, 150, 'shelf-b', 90) + boxes(700, 1290, 286, 'shelf-c', 96) + p('M430 100L440 40L452 40L456 100ZM470 100L474 52L488 52L486 100Z', '#c9973a'), 'filter="url(#am-blur7)"') +
    g(p('M300 -10L330 60L250 96L170 70L210 -10Z', '#2d6a55') + `<ellipse cx="250" cy="92" rx="104" ry="18" fill="#ffe9b0"/>` + line('M330 -20L392 60', '#2d6a55', 14), 'filter="url(#am-blur3)"') +
    p(`M160 96L340 96L760 ${H}L-60 ${H}Z`, '#ffe3a3', 'opacity=".13" filter="url(#am-blur7)"') + `<rect width="${W}" height="${H}" fill="url(#lamp)"/>` +
    p(`M-10 ${HORIZON - 12}h1300v14H-10z`, '#5b3a20') + floorGrid('mat1', '#f2f3b8', 0.4) +
    line(`M1010 ${H - 60}L1290 ${HORIZON + 110}`, '#d59a2c', 16, 'opacity=".55" filter="url(#am-blur3)"') +
    ruin(560, HORIZON + 78, 0.82, '#a87a43', '#ffb27a') + lichen(545, HORIZON + 70, 24, 5) + lichen(735, HORIZON + 78, 20, 9) + lichen(800, HORIZON + 30, 14, 12) + lichen(420, HORIZON + 26, 13, 14) +
    line(`M830 ${HORIZON + 40}v-26M850 ${HORIZON + 42}v-28M870 ${HORIZON + 43}v-24M890 ${HORIZON + 45}v-28M824 ${HORIZON + 24}h74`, '#b58a52', 4) +
    `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
}
function attic(): string {
  const rnd = rand('attic'); let planks = '', motes = '';
  for (let i = -16; i <= 16; i++) planks += `M${r1(W / 2 + i * 54)} ${HORIZON}L${r1(W / 2 + i * 172)} ${H + 30}`;
  for (let i = 0; i < 44; i++) motes += circle(620 + rnd() * 560, 60 + rnd() * 420, 1 + rnd() * 2.2, '#e9f3ff', `opacity="${r1(0.2 + rnd() * 0.5)}"`);
  return `<rect width="${W}" height="${H}" fill="url(#wall2)"/>` +
    g(p(`M-20 -20L-20 ${HORIZON}L240 ${HORIZON}L520 -20Z`, '#4a3323') + p(`M1300 -20L1300 ${HORIZON}L1120 ${HORIZON}L800 -20Z`, '#4a3323') + line(`M-20 ${HORIZON}L420 -20M90 ${HORIZON}L520 -20M1300 ${HORIZON}L920 -20M1190 ${HORIZON}L800 -20`, '#2a1b11', 18) + line('M-20 70H1300', '#5f4229', 26) + line('M-20 60H1300', '#8a6238', 4), 'filter="url(#am-blur3)"') +
    g(circle(930, 130, 84, '#2a1b11') + circle(930, 130, 70, '#a9c8e6') + circle(955, 108, 22, '#f4f8ff') + line('M930 60V200M860 130H1000', '#2a1b11', 9), 'filter="url(#am-blur1)"') +
    p(`M876 90L984 90L820 ${H}L300 ${H}Z`, '#cfe2f7', 'opacity=".12" filter="url(#am-blur7)"') + `<rect width="${W}" height="${H}" fill="url(#moon)"/>` +
    g(p('M60 300V190H230V300Z', '#7a4a26') + p('M60 190Q145 140 230 190Z', '#94602f') + line('M60 222H230M100 172V300M190 172V300', '#c9a24a', 7) + p('M330 300V214H450V300Z', '#b98d57') + p('M330 214l20-18h120l-20 18z', '#8a6638') + p('M1100 300V176H1240V300Z', '#c39a62') + p('M1110 176V110H1210V176Z', '#a87a43') + line('M1170 176V300M1110 150H1210', '#8a6638', 8) + p('M560 300q-20-120 40-140t60 140z', '#d9d2c2', 'opacity=".8"'), 'filter="url(#am-blur3)"') +
    `<rect x="-40" y="${HORIZON}" width="${W + 80}" height="${H}" fill="url(#mat2)"/>` + line(planks, '#22140a', 2.4, 'opacity=".75"') + line(planks, '#c79a63', 0.8, 'opacity=".5" transform="translate(2 0)"') + line(`M120 ${HORIZON + 60}h120M500 ${HORIZON + 140}h180M860 ${HORIZON + 90}h140M240 ${HORIZON + 250}h260M900 ${HORIZON + 280}h260`, '#22140a', 2, 'opacity=".6"') +
    ruin(500, HORIZON + 66, 0.7, '#8a7a5e', '#6f93bd') + lichen(480, HORIZON + 60, 20, 31) + lichen(660, HORIZON + 66, 24, 33) + lichen(1010, HORIZON + 30, 15, 37) +
    motes + `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
}
function showcase(): string {
  const rnd = rand('bokeh'); let bokeh = '';
  for (let i = 0; i < 40; i++) bokeh += circle(rnd() * W, 30 + rnd() * 240, 8 + rnd() * 26, pick(['#ffb85c', '#ff6f5a', '#7fc4ff', '#ffe9b0', '#8fe0b8'], i), `opacity="${r1(0.12 + rnd() * 0.3)}"`);
  return `<rect width="${W}" height="${H}" fill="url(#wall3)"/>` + g(p('M0 300V90H150V300ZM180 300V40H330V300ZM760 300V70H910V300ZM950 300V110H1140V300ZM1160 300V60H1290V300Z', '#141c2e') + bokeh, 'filter="url(#am-blur3)"') +
    g(p('M-20 -10H1300V34H-20Z', '#1c1410') + [180, 480, 800, 1100].map((x) => p(`M${x - 26} 30h52l-8 26h-36z`, '#3a2e26') + `<ellipse cx="${x}" cy="56" rx="19" ry="5" fill="#fff6dc"/>`).join(''), '') +
    [180, 480, 800, 1100].map((x) => p(`M${x - 18} 58H${x + 18}L${x + 190} ${H}H${x - 190}Z`, '#fff2d0', 'opacity=".07"')).join('') +
    `<rect x="-40" y="${HORIZON}" width="${W + 80}" height="${H}" fill="url(#mat3)"/>` + [220, 620, 1040].map((x, i) => `<ellipse cx="${x}" cy="${HORIZON + 130 + i * 20}" rx="330" ry="120" fill="url(#spot)" opacity=".55"/>`).join('') +
    line(`M-20 ${HORIZON}H1300`, '#d8b04a', 5) + line(`M-20 ${HORIZON + 7}H1300`, '#7a5a1a', 2) +
    g(p('M0 0h150v20H0z', '#2a1a12') + p('M10-78h130V0H10z', '#f6f5f0') + p('M20-66h50v34H20z', '#b3281a') + line('M80-60h48M80-48h40M20-20h108M20-10h80', '#8a8378', 4), `transform="translate(560 ${HORIZON + 22}) scale(.8)"`) +
    ruin(880, HORIZON + 40, 0.5, '#8f8a86', '#ffd59a') + lichen(860, HORIZON + 38, 14, 51) + lichen(980, HORIZON + 42, 16, 53) +
    p(`M80 -10L300 -10L-60 ${H}L-300 ${H}ZM360 -10L400 -10L30 ${H}L-10 ${H}ZM1180 -10L1290 -10L900 ${H}L770 ${H}Z`, '#fff', 'opacity=".045"') + `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
}

const cache = new Map<string, string>();
const sceneMarkup = (act: 1 | 2 | 3): string => {
  const key = String(act), hit = cache.get(key);
  if (hit) return hit;
  const s = DEFS + (act === 1 ? workbench() : act === 2 ? attic() : showcase());
  cache.set(key, s);
  return s;
};

/** Grains de poussière en suspension : place, vitesse et retard, tirés une fois pour toutes. */
const MOTES: CSSProperties[] = (() => { const rnd = rand('poussiere'); return Array.from({ length: 16 }, () => ({ left: `${r1(rnd() * 100)}%`, top: `${r1(18 + rnd() * 62)}%`, scale: r1(0.5 + rnd() * 1.1), animationDuration: `${r1(10 + rnd() * 12)}s`, animationDelay: `-${r1(rnd() * 20)}s` })); })();

/** Décor plein cadre. L'image générée `bg/<acte>-<scène>` le remplace, à défaut celle du combat. */
export const Scene = memo(function Scene({ act, kind }: { act: 1 | 2 | 3; kind: SceneKind }) {
  const img = assetImage(`bg/${act}-${kind}`) ?? assetImage(`bg/${act}-combat`);
  const markup = useMemo(() => (img ? '' : sceneMarkup(act)), [img, act]);
  useEffect(startDrift, []);
  return (
    <div className={`scene scene-${kind}`} aria-hidden="true">
      <div className="scene-pan">{img ? <img src={img.src} alt="" draggable={false} /> : <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: markup }} />}</div>
      <div className={`glow glow-${act}`} />
      <div className="motes">{MOTES.map((s, i) => <i key={i} style={s} />)}</div>
    </div>
  );
});
