/** Illustrations provisoires des cartes, artefacts et ravitaillements, composées d'après leurs effets. */
import type { CardDef, Effect, PotionDef, RelicDef, StatusId } from '@angle-mort/engine';
import { type PartId, part } from './parts.ts';
import { at, circle, explosion, g, hash, line, p, pick, r1, rand } from './svg.ts';

export interface Features {
  ops: Set<string>; status: Set<StatusId>;
  hits: number; foes: boolean; bounces: boolean; flank: boolean; through: boolean; pen: number; ally: boolean; force?: 'ricochet' | 'pierce'; tear: boolean;
}

/** Résumé des effets d'un contenu, imbriqués compris. */
export function features(effects: readonly unknown[]): Features {
  const f: Features = { ops: new Set(), status: new Set(), hits: 1, foes: false, bounces: false, flank: false, through: false, pen: 0, ally: false, tear: false };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v !== 'object' || v === null) return;
    const e = v as Partial<Record<string, unknown>>;
    if (typeof e.op === 'string') {
      f.ops.add(e.op);
      if (e.op === 'status' && typeof e.id === 'string') f.status.add(e.id as StatusId);
      if (e.op === 'tear' || (e.op === 'armor' && typeof e.n === 'number' && e.n < 0)) f.tear = true;
      if (e.to === 'allies' || e.to === 'team') f.ally = true;
      if (e.op === 'shot') {
        const s = v as Extract<Effect, { op: 'shot' }>;
        f.pen = Math.max(f.pen, typeof s.pen === 'number' ? s.pen : (s.pen.base ?? 0) + 3);
        f.hits = Math.max(f.hits, typeof s.hits === 'number' ? s.hits : s.hits ? 3 : 1);
        f.foes ||= s.to === 'foes';
        f.bounces ||= !!(s.mods?.bounces || s.mods?.bouncePen || s.mods?.bounceDmg || s.mods?.bounceDmgPct) || !!s.onRicochet?.length;
        f.flank ||= !!s.mods?.flank; f.through ||= !!s.mods?.through;
        f.tear ||= !!(s.mods?.tearOnPierce || s.mods?.tearOnRicochet);
        if (s.mods?.force) f.force = s.mods.force;
      }
    }
    Object.values(e).forEach((x) => { if (typeof x === 'object') walk(x); });
  };
  walk(effects);
  return f;
}

const STATUS_PART: Record<StatusId, PartId> = {
  puissance: 'compressor', calibrage: 'caliper', visee: 'scope', reactif: 'bricks', fumigene: 'smoke', reparation: 'wrench', vernis: 'varnish', soudure: 'iron',
  blocage: 'clamp', fissure: 'cracked', enraye: 'jam', dessoude: 'solder', incendie: 'lighter', dechenille: 'track', aveugle: 'tape', cadence: 'shells', elan: 'track', breche: 'cracked', mine: 'jar',
};
const OP_PART: [string, PartId][] = [
  ['armor', 'hull'], ['plating', 'plate'], ['heal', 'wrench'], ['tear', 'pliers'], ['spendParts', 'gear'], ['spendAllParts', 'gear'], ['parts', 'gear'], ['energy', 'pot'], ['draw', 'notice'],
  ['discover', 'box'], ['pilePick', 'tweezers'], ['handPick', 'knife'], ['addCard', 'box'], ['stance', 'turntable'], ['turret', 'gear'], ['turretGrow', 'wrench'], ['turretFire', 'shells'], ['detonate', 'lighter'], ['cleanse', 'varnish'], ['shot', 'shells'], ['damage', 'lighter'], ['power', 'decal'], ['mod', 'ruler'], ['loseHp', 'glue'],
];

/** Pièces représentatives, de la plus parlante à la plus générique. */
export function partsFor(effects: readonly unknown[], seed: string): PartId[] {
  const f = features(effects), out: PartId[] = [];
  for (const s of f.status) out.push(STATUS_PART[s]);
  for (const [op, id] of OP_PART) if (f.ops.has(op) && !out.includes(id)) out.push(id);
  if (f.ally) out.push('radio');
  if (!out.length) out.push(pick(['tweezers', 'glue', 'ruler', 'decal', 'jar'] as const, hash(seed)));
  return out;
}

// ── Boîte de maquette (tir) ───────────────────────────────────────────────────────────────────────
const SKIES: [string, string, string, string][] = [
  ['#17394f', '#f2b04a', '#8a5a2a', '#4a2f17'], ['#7a1f14', '#e8863a', '#5a2416', '#331009'], ['#5e9bb8', '#cfe3df', '#8fa66b', '#5c7543'],
  ['#2b3f5c', '#c97b5a', '#5a4a4a', '#332a2e'], ['#c9682f', '#ffe0a0', '#a8622e', '#6b3a1a'], ['#33556b', '#b9cfd6', '#cfd8d6', '#96a5a5'], ['#4c3a5e', '#e59a6a', '#6b4a3a', '#3e2a26'],
];
const flyingShell = (x: number, y: number, rot: number, k: number, painted: boolean, heat: boolean): string => {
  const [tip, band] = heat ? ['#6f8f3a', '#3f5520'] : ['#d43f12', '#7a5214'];
  const body = painted ? 'url(#am-brass)' : '#a3aaac', nose = painted ? tip : '#c9cecf', ring = painted ? band : '#707678';
  const trail = line('M-128 -10L-58 -6', '#fff', 2, 'opacity=".7"') + line('M-136 2L-58 1', '#fff', 3, 'opacity=".6"') + line('M-118 12L-58 8', '#fff', 1.6, 'opacity=".7"');
  return g(trail + p('M-52 -15H8C34 -14 50 -6 60 0C50 6 34 14 8 15H-52Z', body) + p('M8 -15C34 -14 50 -6 60 0C50 6 34 14 8 15Z', nose) + p('M10 -11C30 -10.500 42 -6 52 -1.500L10 -4Z', '#fff', 'opacity=".45"') + p('M-52 -17h7v34h-7z', ring) + line('M-10 -15v30M-4 -15v30', painted ? '#5d3c0f' : '#4f5558', 2.6) + line('M-42 -9H4', '#fffbe2', 3, 'stroke-linecap="round" opacity=".85"'), `transform="translate(${x} ${y}) rotate(${rot}) scale(${k})"`);
};
const sparks = (cx: number, cy: number, n: number, seed: number, r0: number, r1x: number): string => {
  const rnd = rand(seed); let s = '';
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = r0 + rnd() * (r1x - r0), l = 10 + rnd() * 24;
    s += line(`M${r1(cx + Math.cos(a) * d)} ${r1(cy + Math.sin(a) * d)}L${r1(cx + Math.cos(a) * (d + l))} ${r1(cy + Math.sin(a) * (d + l))}`, pick(['#ff8f3a', '#ffd061', '#fff3c4'], i), r1(1 + rnd() * 2.2), 'stroke-linecap="round" opacity=".9"');
  }
  return s;
};
const armorWall = (d: string, edge: string): string => p(d, '#33424c') + line(edge, '#93a8b6', 3);
const miniTank = (x: number, y: number, k: number, c: string, flip = false): string =>
  g(p('M-40 14a8 8 0 0 1 8-8h62a8 8 0 0 1 8 8l-7 10h-64z', '#1c1815') + p('M-42 6l8-10h58l16 10z', c) + p('M-20 -4l6-15h24l12 8v7z', c) + p('M20 -14h36v5H20z', c) + [-24, -8, 8, 24].map((cx) => circle(cx, 16, 5.4, c, 'opacity=".75"')).join(''), `transform="translate(${x} ${y}) scale(${flip ? -k : k} ${k})"`);

/** Illustration de boîte, cadre 150 × 112. */
export function shotArt(def: CardDef, painted: boolean, uid: string): string {
  const h = hash(def.id), f = features([...def.effects]), [top, low, hill, ground] = pick(SKIES, h >> 3);
  const heat = f.pen >= 10 || h % 5 === 0;
  let s = `<defs><linearGradient id="sk${uid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient></defs><rect width="150" height="112" fill="url(#sk${uid})"/>`;
  s += p(`M0 ${66 + (h % 9)}C30 52 56 72 90 60S130 54 150 64V112H0Z`, hill) + p(`M0 ${84 + (h % 5)}C40 74 80 88 150 80V112H0Z`, ground);
  const body = f.bounces || f.force === 'ricochet' ? 'ricochet' : f.foes ? 'volley' : f.hits > 1 ? 'burst' : f.flank ? 'flank' : f.through ? 'through' : 'impact';
  switch (body) {
    case 'ricochet':
      s += g(p('M58 78h110v16H58z', '#6d8596') + p('M58 78h110v4H58z', '#a9c0cf'), 'transform="rotate(-16 80 90)"') + line('M-6 26L78 72', '#f3f8f5', 6, 'stroke-dasharray="10 5"') + line('M-6 26L78 72', '#d43f12', 3.4, 'stroke-dasharray="10 5"') + line('M80 72L132 6', '#f3f8f5', 6, 'stroke-dasharray="10 5"') + line('M80 72L132 6', '#d43f12', 3.4, 'stroke-dasharray="10 5"') + sparks(80, 72, 16, h, 8, 24) + explosion(80, 72, 22, h % 97) + flyingShell(120, 24, -52, 0.4, painted, heat);
      break;
    case 'volley':
      s += miniTank(112, 82, 0.5, '#2f3a40', true) + miniTank(78, 88, 0.42, '#3a464d', true) + miniTank(136, 92, 0.44, '#2a3338', true) + [[108, 70, 15], [74, 80, 12], [136, 82, 12]].map(([x, y, r], i) => explosion(x!, y!, r!, h % 50 + i)).join('') + [[32, 20, 24], [18, 44, 20], [48, 6, 28]].map(([x, y, r]) => flyingShell(x!, y!, r!, 0.36, painted, heat)).join('');
      break;
    case 'burst':
      s += armorWall('M126 -4H154V116H118L136 70L124 50Z', 'M126 -4L124 50L136 70L118 116') + sparks(122, 52, 22, h, 8, 44) + explosion(122, 54, 26, h % 83);
      for (let i = Math.min(4, f.hits) - 1; i >= 0; i--) s += flyingShell(76 - i * 27, 48 + (i % 2 ? 24 : 0) - i * 5, -5 + i * 2, 0.46, painted, heat);
      break;
    case 'flank':
      s += miniTank(100, 70, 0.86, '#39474f') + sparks(84, 62, 18, h, 6, 28) + explosion(84, 66, 20, h % 71) + p('M118 104L96 82L92 90L78 66L104 72L98 78L122 100Z', '#d43f12', 'stroke="#f3f8f5" stroke-width="2.500" stroke-linejoin="round" paint-order="stroke"') + flyingShell(40, 92, -36, 0.5, painted, heat);
      break;
    case 'through':
      s += p('M66 -4H82V46L74 52L66 46ZM66 116H82V70L74 64L66 70Z', '#33424c', 'stroke="#93a8b6" stroke-width="2"') + p('M126 -4H142V116H126Z', '#33424c', 'stroke="#93a8b6" stroke-width="2"') + sparks(74, 58, 14, h, 8, 26) + explosion(74, 58, 18, h % 61) + explosion(126, 58, 22, h % 59) + flyingShell(104, 58, 0, 0.42, painted, heat);
      break;
    default:
      s += armorWall('M124 -4H154V116H112L134 70L122 50Z', 'M124 -4L122 50L134 70L112 116') + sparks(116, 56, 26, h, 10, 60) + explosion(116, 56, 34 + (h % 8), h % 89) + flyingShell(62, 64, -8 + (h % 7) - 3, 0.86, painted, heat);
  }
  if (f.ops.has('spendParts') || f.ops.has('spendAllParts') || f.ops.has('parts')) s += at(4, 72, part('gear', painted), 'scale(.42)');
  if (f.tear) s += at(6, 6, part('pliers', painted), 'scale(.4)');
  const [st] = f.status;
  if (st) s += at(104, 74, part(STATUS_PART[st], painted), 'scale(.42)');
  return s;
}

// ── Grappe à détacher (manœuvre) ──────────────────────────────────────────────────────────────────
const stub = (d: string): string => line(d, '#555a5e', 6) + line(d, '#9aa1a3', 4) + line(d, '#d7d9da', 1.2, 'transform="translate(-.8 -1)"');

/** Pièces accrochées à leur grappe, cadre 132 × 97 (intérieur de la grappe). */
export function sprueArt(def: CardDef, painted: boolean): string {
  const ids = partsFor(def.effects, def.id).slice(0, 2), h = hash(def.id);
  const [a, b] = ids;
  const shadow = (s: string): string => g(s, 'filter="drop-shadow(2px 4px 1.500px rgba(0,0,0,.38))"');
  if (a && b) return stub('M0 26L30 32') + stub('M132 62L104 60') + stub('M46 97L44 78') + stub(`M${84 + (h % 12)} 0L88 22`) + shadow(at(2, 8, part(a, painted), 'scale(.74)')) + shadow(at(62, 32, part(b, painted), 'scale(.7)'));
  return stub('M0 30L28 40') + stub('M132 34L108 44') + stub(`M${58 + (h % 16)} 0L66 18`) + stub('M44 97L46 76') + stub('M92 97L88 74') + (a ? shadow(at(18, 10, part(a, painted), `rotate(${(h % 9) - 4} 50 40) scale(.96)`)) : '');
}

/** Carte à débloquer, encore accrochée à la grappe de l'atelier : cadre 120 × 92, les attaches débordent jusqu'aux montants. */
export function pieceArt(def: CardDef, painted: boolean): string {
  const f = features(def.effects), all = partsFor(def.effects, def.id), extra = all.find((x) => x !== 'shells');
  const shell: PartId = f.through ? 'barrel' : f.hits > 1 || f.foes ? 'shells' : 'shell', trick: PartId | undefined = f.bounces || f.force === 'ricochet' ? 'spring' : f.flank ? 'caliper' : f.pen >= 9 ? 'ruler' : undefined;
  const [a, b] = def.type === 'shot' ? [shell, extra ?? trick] : all, h = hash(def.id), [d, m, l] = painted ? ['#7a5006', '#d99b1c', '#ffe08a'] : ['#555a5e', '#9aa1a3', '#d7d9da'];
  const arm = (path: string): string => line(path, d, 6) + line(path, m, 4) + line(path, l, 1.2, 'transform="translate(-.8 -1)"');
  const lay = (id: PartId, x: number, y: number, s: number, r = 0): string => at(x, y, part(id, painted), `scale(${s}) rotate(${r} 50 40)`);
  const pieces = a && b ? lay(a, 4, 4, 0.66) + lay(b, 54, 34, 0.62) : a ? lay(a, 14, 8, 0.92, (h % 9) - 4) : '';
  return arm(`M-40 ${34 + (h % 14)}H26`) + arm(`M160 ${44 + (h % 16)}H92`) + arm(`M${46 + (h % 24)} -40V22`) + arm(`M${40 + (h % 36)} 140V66`) + g(pieces, 'filter="drop-shadow(2px 3px 1px rgba(0,0,0,.4))"');
}

// ── Plan de montage (système) ─────────────────────────────────────────────────────────────────────
export function planArt(def: CardDef, painted: boolean): string {
  const [a = 'decal', b] = partsFor(def.effects, def.id), h = hash(def.id);
  let grid = '';
  for (let x = 0; x <= 150; x += 12.5) grid += `M${x} 0V112`;
  for (let y = 6; y <= 112; y += 12.5) grid += `M0 ${y}H150`;
  const lead = line('M96 42L126 20H146', '#f3f8f5', 1.4) + circle(96, 42, 2.4, '#f3f8f5') + line('M44 78L22 96H4', '#f3f8f5', 1.4) + circle(44, 78, 2.4, '#f3f8f5') + line('M112 16h28M6 92h14', '#f3f8f5', 1.2, 'opacity=".6"');
  const dims = line('M22 12H112M22 8V16M112 8V16', '#f3f8f5', 1.2) + line('M12 22V84M8 22H16M8 84H16', '#f3f8f5', 1.2);
  return `<rect width="150" height="112" fill="${painted ? '#23628f' : '#3d5566'}"/>` + line(grid, '#fff', 0.6, 'opacity=".22"') + circle(68, 52, 42, 'none', 'stroke="#f3f8f5" stroke-width="1" stroke-dasharray="5 4" opacity=".7"') + dims + at(22, 14, part(a, painted), 'scale(.94)') + (b ? at(98 + (h % 4), 66, part(b, painted), 'scale(.46)') : '') + lead;
}

// ── Pièce ratée (panne) ───────────────────────────────────────────────────────────────────────────
export function faultArt(def: CardDef): string {
  const h = hash(def.id), a = pick(['cracked', 'jam', 'track', 'glue', 'spring', 'barrel', 'tape', 'solder'] as const, h);
  return `<rect width="150" height="112" fill="#57503f"/>` + p('M0 0H150V112H0Z', 'url(#am-kraft)', 'opacity=".55"') + at(26, 18, part(a, false), `rotate(${(h % 22) - 11} 50 40)`) + p('M96 78q-14 6-8 16t22 6 26-8-8-16-32 2z', '#e6d9a8', 'opacity=".75"') + p('M104 82q-6 3-3 7', 'none', 'stroke="#fff" stroke-width="2.400" stroke-linecap="round"') + g(p('M-20 0H190V13H-20Z', '#ffc91f') + line(Array.from({ length: 16 }, (_, i) => `M${-16 + i * 14} 0l-9 13`).join(''), '#0b2c38', 6), 'transform="rotate(-7) translate(0 96)"');
}

// ── Artefacts et ravitaillements ──────────────────────────────────────────────────────────────────
const TILES = ['#0b7285', '#c23a0f', '#3f6b4d', '#8a5a2a', '#5a4a72', '#c07a1a', '#3a4d5c', '#7a3b52'];
const RELIC_PARTS: readonly PartId[] = ['compressor', 'medal', 'magnet', 'bulb', 'ruler', 'jar', 'net', 'crew', 'spring', 'barrel', 'decal', 'glue', 'coin', 'radio', 'tweezers', 'knife', 'gear', 'clamp', 'varnish', 'scope'];

/** Artefact : pièce peinte posée sur un socle de couleur, cadre 100 × 100. `painted` faux : encore en plastique gris. */
export function relicArt(def: RelicDef, painted = true): string {
  const h = hash(def.id), own = partsFor([...(def.hooks ?? []).map((x) => x.do), ...(def.onPickup ?? [])], def.id);
  const id = def.hooks?.length && h % 3 ? own[0] ?? pick(RELIC_PARTS, h) : pick(RELIC_PARTS, h >> 2), base = painted ? pick(TILES, h >> 5) : '#8a9194';
  const paint = pick(['#d43f12', '#ffc91f', '#3f8f72', '#0b7285', '#b8643a', '#8f9f6d', '#c9ced0'], h >> 9);
  return `<ellipse cx="51" cy="84" rx="44" ry="12" fill="#000" opacity=".35"/><path d="M8 74v7q0 13 42 13t42-13v-7z" fill="${base}"/><path d="M8 74v7q0 13 42 13t42-13v-7z" fill="#000" opacity=".35"/><ellipse cx="50" cy="74" rx="42" ry="12" fill="${base}"/><ellipse cx="50" cy="73" rx="34" ry="8.500" fill="none" stroke="#fff" stroke-width="1.200" opacity=".5"/>` + g(part(id, painted, paint), 'transform="translate(8 0) scale(.84)" filter="drop-shadow(1.500px 3px 1px rgba(0,0,0,.45))"');
}
const POTION_SHAPES: readonly PartId[] = ['pot', 'varnish', 'jar', 'glue', 'smoke'];
/** Ravitaillement : flacon d'atelier, cadre 100 × 100. */
export function potionArt(def: PotionDef): string {
  const h = hash(def.id), own = partsFor(def.effects, def.id)[0];
  const shape = own === 'smoke' || own === 'varnish' ? own : pick(POTION_SHAPES, h);
  const paint = pick(['#d43f12', '#ffc91f', '#3f8f72', '#0b7285', '#8a4f96', '#5b7a3a', '#d5822d'], h >> 4);
  return `<ellipse cx="52" cy="90" rx="34" ry="7" fill="#000" opacity=".35"/>` + at(0, 12, part(shape, true, paint)) + (own && own !== shape ? at(52, 52, part(own, true), 'scale(.44)') : '');
}
