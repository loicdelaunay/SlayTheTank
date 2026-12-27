/**
 * Son : bruitages synthétisés en WebAudio (aucun fichier), musique lue depuis le manifeste avec fondu.
 * Le contexte ne démarre qu'après un premier geste, comme l'exigent les navigateurs.
 */
import { assetTrack } from '../art/manifest.ts';
import { useSettings } from '../store/settings.ts';

export type Sfx =
  | 'click' | 'hover' | 'card' | 'deal' | 'swish' | 'thud' | 'skid' | 'energy' | 'shot' | 'pellet' | 'ping' | 'pong' | 'shotHeavy' | 'enemyShot' | 'pierce' | 'ricochet' | 'wear' | 'tear' | 'plating' | 'blocked' | 'damage' | 'heal'
  | 'buff' | 'debuff' | 'death' | 'relic' | 'coin' | 'paint' | 'turn' | 'ready' | 'signal' | 'victory' | 'defeat' | 'error' | 'fire' | 'summon' | 'exhaust' | 'drive';
export type Track = 'menu' | 'map-1' | 'map-2' | 'map-3' | 'combat-1' | 'combat-2' | 'combat-3' | 'elite' | 'boss-1' | 'boss-2' | 'boss-3' | 'shop' | 'rest' | 'event' | 'victory' | 'defeat';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let noise: AudioBuffer | null = null;
const lastPlayed = new Map<Sfx, number>();
/** Les enveloppes courtes sonnent faible : on remonte l'ensemble, le limiteur retient les pics. */
const LOUDNESS = 2.3;

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof AudioContext === 'undefined') return null;
  ctx = new AudioContext({ latencyHint: 'interactive' });
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -14; limiter.ratio.value = 6; limiter.attack.value = 0.002; limiter.release.value = 0.18;
  out = ctx.createGain();
  out.connect(limiter).connect(ctx.destination);
  const len = ctx.sampleRate * 2;
  noise = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  applyVolumes();
  return ctx;
}
/** À appeler au premier geste de l'utilisateur. */
export function unlockAudio(): void {
  const c = context();
  if (c && c.state !== 'running') void c.resume();
  unlockVoices();
  startMusic();
}

// ─── Briques de synthèse ──────────────────────────────────────────────────────────────────────────
interface Tone { type?: OscillatorType; f: number; to?: number; at?: number; dur: number; gain: number; attack?: number; q?: number; filter?: number }
function tone(c: AudioContext, bus: AudioNode, o: Tone): void {
  const t = c.currentTime + (o.at ?? 0), osc = c.createOscillator(), g = c.createGain();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.004));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  osc.connect(g).connect(bus);
  osc.start(t); osc.stop(t + o.dur + 0.02);
}
interface Hiss { type?: BiquadFilterType; f: number; to?: number; q?: number; at?: number; dur: number; gain: number; attack?: number }
function hiss(c: AudioContext, bus: AudioNode, o: Hiss): void {
  if (!noise) return;
  const t = c.currentTime + (o.at ?? 0), src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  src.buffer = noise;
  f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.f, t);
  if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.to), t + o.dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.003));
  g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f).connect(g).connect(bus);
  src.start(t, Math.random() * 1.2); src.stop(t + o.dur + 0.02);
}
/** Métal frappé : partiels inharmoniques, comme une plaque d'acier. */
const clang = (c: AudioContext, bus: AudioNode, base: number, dur: number, gain: number, at = 0): void =>
  [1, 2.76, 5.4, 8.93, 11.34].forEach((k, i) => tone(c, bus, { type: 'sine', f: base * k * (1 + (Math.random() - 0.5) * 0.02), at, dur: dur / (1 + i * 0.55), gain: gain / (1 + i * 0.8) }));

const vary = (n: number, k = 0.06): number => n * (1 + (Math.random() - 0.5) * 2 * k);

const SOUNDS: Record<Sfx, (c: AudioContext, b: AudioNode) => void> = {
  click: (c, b) => { hiss(c, b, { f: 2600, q: 2, dur: 0.045, gain: 0.6 }); tone(c, b, { type: 'triangle', f: 620, to: 420, dur: 0.07, gain: 0.26 }); },
  hover: (c, b) => tone(c, b, { type: 'triangle', f: 900, dur: 0.04, gain: 0.07 }),
  card: (c, b) => { hiss(c, b, { f: 1400, to: 4200, q: 0.8, dur: 0.14, gain: 0.22, attack: 0.03 }); hiss(c, b, { f: 700, q: 2, at: 0.1, dur: 0.05, gain: 0.3 }); },
  deal: (c, b) => { hiss(c, b, { f: vary(2600, 0.25), to: 5000, q: 1.1, dur: 0.06, gain: 0.15, attack: 0.012 }); tone(c, b, { type: 'triangle', f: vary(300, 0.15), to: 210, at: 0.03, dur: 0.05, gain: 0.07 }); },
  energy: (c, b) => { tone(c, b, { f: 520, to: 780, dur: 0.12, gain: 0.16 }); tone(c, b, { f: 1040, to: 1560, at: 0.05, dur: 0.18, gain: 0.14 }); hiss(c, b, { f: 900, q: 4, dur: 0.12, gain: 0.18 }); },
  shot: (c, b) => { hiss(c, b, { type: 'lowpass', f: 3800, to: 240, dur: 0.32, gain: 0.75 }); tone(c, b, { f: vary(150), to: 42, dur: 0.3, gain: 0.8 }); hiss(c, b, { type: 'highpass', f: 3000, dur: 0.05, gain: 0.35 }); },
  // Rafale : des coups secs et courts, assez doux pour s'enchaîner par dizaines.
  pellet: (c, b) => { hiss(c, b, { type: 'lowpass', f: vary(4200, 0.15), to: 700, dur: 0.07, gain: 0.34 }); tone(c, b, { f: vary(230, 0.12), to: 90, dur: 0.06, gain: 0.3 }); },
  ping: (c, b) => { hiss(c, b, { f: vary(1500, 0.2), q: 2, dur: 0.04, gain: 0.26 }); },
  pong: (c, b) => { tone(c, b, { type: 'triangle', f: vary(2300, 0.2), to: 1700, dur: 0.05, gain: 0.07 }); },
  shotHeavy: (c, b) => { hiss(c, b, { type: 'lowpass', f: 2600, to: 120, dur: 0.6, gain: 0.95 }); tone(c, b, { f: 105, to: 28, dur: 0.55, gain: 1 }); hiss(c, b, { type: 'highpass', f: 2400, dur: 0.06, gain: 0.4 }); },
  enemyShot: (c, b) => { hiss(c, b, { type: 'lowpass', f: 2400, to: 200, dur: 0.28, gain: 0.55 }); tone(c, b, { type: 'triangle', f: vary(118), to: 38, dur: 0.28, gain: 0.7 }); },
  // Passage d'écran : un souffle, sans note.
  swish: (c, b) => hiss(c, b, { f: 500, to: 2600, q: 0.7, dur: 0.3, gain: 0.2, attack: 0.12 }),
  // Grave ajouté aux gros coups : on le sent plus qu'on ne l'entend.
  thud: (c, b) => { tone(c, b, { f: 88, to: 26, dur: 0.6, gain: 1 }); hiss(c, b, { type: 'lowpass', f: 420, to: 60, dur: 0.42, gain: 0.7 }); clang(c, b, vary(130), 0.5, 0.12, 0.02); },
  // Obus dévié qui part au loin.
  skid: (c, b) => tone(c, b, { type: 'sine', f: vary(2500, 0.15), to: 900, at: 0.05, dur: 0.6, gain: 0.05, attack: 0.04 }),
  // Perforation : choc sourd, plastique qui casse, grave plein.
  pierce: (c, b) => { tone(c, b, { type: 'square', f: 210, to: 52, dur: 0.16, gain: 0.3 }); hiss(c, b, { f: 1900, to: 300, q: 0.7, dur: 0.22, gain: 0.8 }); hiss(c, b, { type: 'highpass', f: 4200, at: 0.03, dur: 0.14, gain: 0.25 }); tone(c, b, { f: 70, to: 32, at: 0.01, dur: 0.3, gain: 0.7 }); },
  // Ricochet : métal clair puis sifflement descendant, impossible à confondre avec la perforation.
  ricochet: (c, b) => { clang(c, b, vary(560, 0.08), 0.5, 0.26); hiss(c, b, { type: 'highpass', f: 6000, dur: 0.04, gain: 0.4 }); tone(c, b, { type: 'sine', f: vary(3400, 0.12), to: 760, at: 0.04, dur: 0.44, gain: 0.13, attack: 0.02 }); tone(c, b, { type: 'triangle', f: vary(3150, 0.12), to: 690, at: 0.05, dur: 0.4, gain: 0.06, attack: 0.02 }); },
  wear: (c, b) => { hiss(c, b, { f: 1100, to: 500, q: 2, dur: 0.12, gain: 0.5 }); tone(c, b, { type: 'triangle', f: 330, to: 250, dur: 0.12, gain: 0.24 }); },
  tear: (c, b) => { hiss(c, b, { f: 900, to: 2600, q: 2.4, dur: 0.24, gain: 0.45, attack: 0.05 }); clang(c, b, 300, 0.24, 0.16, 0.16); },
  plating: (c, b) => { clang(c, b, vary(240), 0.2, 0.2); hiss(c, b, { f: 800, q: 2, dur: 0.07, gain: 0.3 }); tone(c, b, { f: 170, to: 130, dur: 0.14, gain: 0.3 }); },
  blocked: (c, b) => { clang(c, b, vary(190), 0.24, 0.24); tone(c, b, { f: 120, to: 80, dur: 0.12, gain: 0.35 }); },
  damage: (c, b) => { tone(c, b, { type: 'sawtooth', f: 160, to: 50, dur: 0.18, gain: 0.26 }); hiss(c, b, { type: 'lowpass', f: 900, dur: 0.16, gain: 0.5 }); },
  heal: (c, b) => [523, 659, 784].forEach((f, i) => tone(c, b, { f, at: i * 0.07, dur: 0.28, gain: 0.13, attack: 0.02 })),
  buff: (c, b) => [392, 587].forEach((f, i) => tone(c, b, { type: 'triangle', f, at: i * 0.07, dur: 0.22, gain: 0.15, attack: 0.01 })),
  debuff: (c, b) => [330, 233].forEach((f, i) => tone(c, b, { type: 'sawtooth', f, at: i * 0.08, dur: 0.22, gain: 0.07, attack: 0.01 })),
  death: (c, b) => { hiss(c, b, { type: 'lowpass', f: 2200, to: 80, dur: 1, gain: 1 }); tone(c, b, { f: 90, to: 24, dur: 0.9, gain: 0.9 }); for (let i = 0; i < 7; i++) clang(c, b, vary(420, 0.5), 0.16, 0.08, 0.14 + i * 0.07); },
  relic: (c, b) => [784, 988, 1318, 1568].forEach((f, i) => tone(c, b, { f, at: i * 0.05, dur: 0.4, gain: 0.08, attack: 0.008 })),
  coin: (c, b) => { for (let i = 0; i < 4; i++) clang(c, b, vary(1250, 0.15), 0.12, 0.07, i * 0.05); },
  paint: (c, b) => { hiss(c, b, { type: 'highpass', f: 2600, dur: 0.5, gain: 0.28, attack: 0.12 }); tone(c, b, { f: 660, to: 990, at: 0.42, dur: 0.3, gain: 0.12 }); },
  turn: (c, b) => { tone(c, b, { type: 'triangle', f: 294, dur: 0.18, gain: 0.18 }); tone(c, b, { type: 'triangle', f: 440, at: 0.12, dur: 0.3, gain: 0.18 }); },
  ready: (c, b) => { hiss(c, b, { f: 1000, q: 3, dur: 0.05, gain: 0.35 }); tone(c, b, { type: 'triangle', f: 370, at: 0.03, dur: 0.16, gain: 0.18 }); },
  signal: (c, b) => { hiss(c, b, { f: 1700, q: 1.4, dur: 0.07, gain: 0.18 }); tone(c, b, { type: 'square', f: 1180, at: 0.06, dur: 0.06, gain: 0.06 }); tone(c, b, { type: 'square', f: 1480, at: 0.13, dur: 0.07, gain: 0.06 }); },
  victory: (c, b) => [392, 523, 659, 784, 1046].forEach((f, i) => { tone(c, b, { type: 'triangle', f, at: i * 0.13, dur: i === 4 ? 1.2 : 0.3, gain: 0.2, attack: 0.012 }); tone(c, b, { type: 'sawtooth', f: f / 2, at: i * 0.13, dur: i === 4 ? 1 : 0.26, gain: 0.05, attack: 0.02 }); }),
  defeat: (c, b) => [330, 311, 262, 196].forEach((f, i) => tone(c, b, { type: 'triangle', f, at: i * 0.26, dur: i === 3 ? 1.3 : 0.4, gain: 0.18, attack: 0.03 })),
  error: (c, b) => { tone(c, b, { type: 'square', f: 190, dur: 0.08, gain: 0.09 }); tone(c, b, { type: 'square', f: 150, at: 0.09, dur: 0.12, gain: 0.09 }); },
  fire: (c, b) => { hiss(c, b, { type: 'lowpass', f: 500, to: 1900, dur: 0.5, gain: 0.5, attack: 0.1 }); hiss(c, b, { type: 'highpass', f: 5000, at: 0.1, dur: 0.3, gain: 0.08 }); },
  summon: (c, b) => { for (let i = 0; i < 3; i++) hiss(c, b, { f: 700 + i * 260, q: 5, at: i * 0.08, dur: 0.06, gain: 0.4 }); tone(c, b, { type: 'triangle', f: 160, to: 240, at: 0.22, dur: 0.24, gain: 0.2 }); },
  exhaust: (c, b) => { hiss(c, b, { type: 'highpass', f: 2400, dur: 0.07, gain: 0.3 }); hiss(c, b, { type: 'highpass', f: 2000, at: 0.1, dur: 0.09, gain: 0.3 }); },
  drive: (c, b) => { hiss(c, b, { type: 'lowpass', f: 220, dur: 0.7, gain: 0.5, attack: 0.15 }); tone(c, b, { type: 'sawtooth', f: 48, to: 62, dur: 0.7, gain: 0.16, attack: 0.15 }); },
};

/** Joue un bruitage. Le même son est limité à un tous les 35 ms pour éviter la saturation. */
export function sfx(name: Sfx): void {
  const s = useSettings.getState();
  if (s.muted || s.sfx <= 0 || s.master <= 0 || !ctx || !out || ctx.state !== 'running') return;
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -100) < 35) return;
  lastPlayed.set(name, now);
  const bus = ctx.createGain();
  bus.gain.value = s.sfx * LOUDNESS;
  bus.connect(out);
  SOUNDS[name](ctx, bus);
  setTimeout(() => bus.disconnect(), 3000);
}

// ─── Musique ──────────────────────────────────────────────────────────────────────────────────────
/** Un lecteur et son réglage de niveau. iOS ignore `volume` : dès que le contexte existe, le niveau passe par WebAudio. */
interface Voice { el: HTMLAudioElement; gain: GainNode | null; mix: number }
interface Playing { track: Track; src: string; voice: Voice; level: number; loop?: { start: number; end: number }; spare?: Voice; timer?: ReturnType<typeof setTimeout> }
let wanted: Track | null = null;
let current: Playing | null = null;
const fading = new Set<Playing>();
let ticker: ReturnType<typeof setInterval> | undefined;
/** Élan pris par le second lecteur avant le raccord, et durée du fondu entre les deux, en secondes. */
const RUN_UP = 0.4, SEAM = 0.12;

const musicVolume = (): number => { const s = useSettings.getState(); return s.muted ? 0 : s.master * s.music; };
function setLevel(v: Voice, level: number, ramp = 0.03): void {
  const value = Math.min(1, musicVolume() * level * v.mix);
  if (v.gain && ctx) { v.gain.gain.cancelScheduledValues(ctx.currentTime); v.gain.gain.setTargetAtTime(value, ctx.currentTime, ramp / 3); } else v.el.volume = value;
}
function levels(p: Playing, ramp?: number): void { setLevel(p.voice, p.level, ramp); if (p.spare) setLevel(p.spare, p.level, ramp); }
function applyVolumes(): void {
  const s = useSettings.getState();
  if (out) out.gain.value = s.muted ? 0 : s.master;
  if (current) levels(current);
}
useSettings.subscribe(applyVolumes);

/**
 * Réserve de lecteurs. Safari sur iPhone n'autorise à jouer que les éléments touchés par un geste :
 * on en débloque quelques-uns au premier toucher, puis on les réutilise pour toutes les pistes.
 */
const idle: Voice[] = [];
let unlocked = false;
const newVoice = (): Voice => ({ el: new Audio(), gain: null, mix: 1 });
function unlockVoices(): void {
  if (unlocked || navigator.userActivation?.isActive === false) return;
  unlocked = true;
  while (idle.length < 6) idle.push(newVoice());
  for (const v of [...idle, ...(current ? [current.voice] : [])]) if (v.el.paused) v.el.load();
}
function makeVoice(src: string, mix: number): Voice {
  const v = idle.pop() ?? newVoice();
  v.mix = mix; v.el.preload = 'auto'; v.el.loop = false; v.el.src = src;
  if (v.gain) v.gain.gain.value = 0; else v.el.volume = 0;
  return v;
}
function play(v: Voice, level: number): void {
  if (ctx && !v.gain) {
    v.gain = ctx.createGain(); v.gain.gain.value = 0;
    ctx.createMediaElementSource(v.el).connect(v.gain).connect(ctx.destination);
    v.el.volume = 1;
  }
  setLevel(v, level);
  void v.el.play().catch(() => undefined); // bloquée avant le premier geste : unlockAudio réessaiera
}
function release(v: Voice | undefined): void {
  if (!v) return;
  v.el.onplaying = null; v.el.pause(); v.el.removeAttribute('src'); v.el.load();
  idle.push(v);
}
function halt(p: Playing): void { clearTimeout(p.timer); release(p.voice); release(p.spare); p.spare = undefined; }
function pause(p: Playing): void { clearTimeout(p.timer); release(p.spare); p.spare = undefined; p.voice.mix = 1; p.voice.el.pause(); }
function resume(p: Playing): void { play(p.voice, p.level); arm(p); }

/**
 * Boucle sans trou : un second lecteur part un peu avant le point de départ, en silence, puis prend le
 * relais au raccord. Un simple retour en arrière sur le même lecteur s'entendrait.
 */
function arm(p: Playing): void {
  clearTimeout(p.timer);
  const { loop } = p, el = p.voice.el;
  if (!loop || el.paused) return;
  const left = loop.end - el.currentTime, runUp = Math.min(RUN_UP, loop.start);
  const later = (s: number, f: () => void): void => { p.timer = setTimeout(f, Math.max(0, s * 1000)); };
  if (left > 12) return later(left - 10, () => arm(p));
  if (!p.spare) { p.spare = makeVoice(p.src, 0); p.spare.el.currentTime = loop.start - runUp; }
  if (left > runUp + 0.3) return later(left - runUp - 0.1, () => arm(p));
  later(left - runUp, () => {
    const next = p.spare;
    if (!next) return;
    play(next, p.level);
    const handOver = (): void => {
      const lag = loop.start - next.el.currentTime;
      if (lag > 0.015 && !p.voice.el.ended) return later(Math.min(lag, 0.1), handOver);
      const old = p.voice;
      next.mix = 1; old.mix = 0;
      setLevel(next, p.level, SEAM / 2); setLevel(old, p.level, SEAM);
      p.voice = next; p.spare = undefined;
      setTimeout(() => release(old), SEAM * 4000);
      arm(p);
    };
    later(runUp, handOver);
  });
}

function tick(): void {
  if (current && current.level < 1) { current.level = Math.min(1, current.level + 0.05); levels(current, 0.06); }
  for (const p of fading) {
    p.level -= 0.05;
    if (p.level <= 0) { halt(p); fading.delete(p); } else levels(p, 0.06);
  }
  if (!fading.size && (!current || current.level >= 1)) { clearInterval(ticker); ticker = undefined; }
}
function startMusic(): void {
  if (current?.track === wanted) { if (current && current.voice.el.paused && !current.voice.el.ended && !document.hidden) resume(current); return; }
  if (current) { fading.add(current); current = null; }
  const src = wanted ? assetTrack(wanted) : undefined;
  if (wanted && src) {
    const once = wanted === 'victory' || wanted === 'defeat', voice = makeVoice(src.src, 1);
    const loop = !once && src.loopEnd !== undefined ? { start: src.loopStart ?? 0, end: src.loopEnd } : undefined;
    const p: Playing = { track: wanted, src: src.src, voice, level: 0, ...(loop && { loop }) };
    voice.el.loop = !once && !loop;
    voice.el.onplaying = () => { if (p.voice === voice && !p.spare) arm(p); };
    current = p;
    if (!document.hidden) play(voice, 0);
  }
  ticker ??= setInterval(tick, 50);
}
/** Change de piste avec un fondu. Une piste absente du manifeste donne un silence propre. */
export function playMusic(track: Track | null): void {
  if (wanted === track) return;
  wanted = track;
  startMusic();
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (current) pause(current); return; }
  if (ctx && ctx.state !== 'running') void ctx.resume();
  if (current && !current.voice.el.ended) resume(current);
});
