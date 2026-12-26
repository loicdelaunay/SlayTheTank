import { describe, expect, it } from 'vitest';
import { applyAction, createRun, describeCard, CARDS, ENEMIES, EVENTS, POTIONS, previewShot, RELICS, TANKS, viewFor, type GameEvent, type RunState, type RunView, type ShotPreview } from '@angle-mort/engine';
import { DICT } from '../src/i18n/dict.ts';
import { errorText, format, isKey, translate } from '../src/i18n/index.ts';
import { LEGAL, legalParts, missingFields } from '../src/i18n/legal.ts';
import { tokenize } from '../src/ui/RichText.tsx';
import { layoutStage } from '../src/combat/layout.ts';
import { applyBeat, applyImpact, dispOf, toBeats } from '../src/combat/playback.ts';
import { linkSegments } from '../src/combat/Trajectory.tsx';
import { parseManifest } from '../src/art/manifest.ts';
import { drawTank, SIZE_SCALE } from '../src/art/tank.ts';
import { faultArt, partsFor, planArt, potionArt, relicArt, shotArt, sprueArt } from '../src/art/cardArt.ts';
import { hex, shade } from '../src/art/svg.ts';
import { lobbyCode } from '../src/router.ts';

describe('textes', () => {
  it('accorde au pluriel selon la langue', () => {
    expect(format('{n|une carte|{n} cartes}', 'fr', { n: 1 })).toBe('une carte');
    expect(format('{n|une carte|{n} cartes}', 'fr', { n: 3 })).toBe('3 cartes');
    expect(format('{n|one card|{n} cards}', 'en', { n: 0 })).toBe('0 cards');
    expect(format('{a} et {b}', 'fr', { a: 1 })).toBe('1 et {b}');
  });
  it('a les mêmes paramètres dans les deux langues, et aucun texte vide', () => {
    const names = (s: string): string[] => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]!))].sort();
    for (const [key, v] of Object.entries(DICT)) {
      expect(v.fr, key).not.toBe('');
      expect(v.en, key).not.toBe('');
      expect(names(v.fr), key).toEqual(names(v.en));
    }
  });
  it('traduit chaque code de refus du moteur et du serveur', () => {
    const codes = ['bad-request', 'unauthorized', 'forbidden', 'not-found', 'rate-limited', 'server-error', 'email-taken', 'name-taken', 'bad-name', 'weak-password', 'bad-credentials', 'email-unverified', 'bad-token', 'lobby-full', 'lobby-started', 'already-in-lobby', 'not-host', 'not-ready', 'difficulty-locked', 'run-active',
      'not-your-turn', 'bad-phase', 'unknown-player', 'no-energy', 'bad-target', 'unplayable', 'not-in-hand', 'pending-choice', 'bad-choice', 'not-enough-scrap', 'already-done', 'bad-node', 'dead', 'network'];
    for (const c of codes) expect(isKey(`err.${c}`), c).toBe(true);
    expect(errorText('fr', 'code-inconnu')).toBe(translate('fr', 'err.server-error'));
  });
  it('marque les champs légaux à compléter', () => {
    for (const doc of Object.values(LEGAL)) for (const s of doc) for (const p of s.p) expect((p.fr.match(/\[\[/g) ?? []).length).toBe((p.en.match(/\[\[/g) ?? []).length);
  });
  it('surligne un champ légal vide, et reprend sa valeur partout une fois rempli', () => {
    const asked = new Set(Object.values(LEGAL).flat().flatMap((s) => s.p).flatMap((p) => [...`${p.fr} ${p.en}`.matchAll(/\[\[(\w+)\]\]/g)].map((m) => m[1]!)));
    expect(asked.size).toBeGreaterThan(8);
    for (const id of asked) expect(legalParts(`[[${id}]]`, 'fr')[0]!.text, id).not.toContain('[['); // champ connu
    for (const id of missingFields()) { expect([...asked]).toContain(id); expect(legalParts(`[[${id}]]`, 'fr')).toMatchObject([{ blank: true, text: expect.stringMatching(/^À COMPLÉTER : ./) }]); }
    const filled = { email: { ask: { fr: 'x', en: 'x' }, value: { fr: 'contact@exemple.fr', en: 'contact@exemple.fr' } } };
    expect(legalParts('Écris à [[email]].', 'fr', filled)).toEqual([{ text: 'Écris à ', blank: false }, { text: 'contact@exemple.fr', blank: false }, { text: '.', blank: false }]);
  });
  it('découpe les balises de règles', () => {
    expect(tokenize('Inflige {dmg:9} dégâts, **PEN** {pen:7}.')).toEqual([
      { t: 'text', v: 'Inflige ' }, { t: 'num', tag: 'dmg', v: '9' }, { t: 'text', v: ' dégâts, ' }, { t: 'kw', v: 'PEN' }, { t: 'text', v: ' ' }, { t: 'num', tag: 'pen', v: '7' }, { t: 'text', v: '.' }]);
  });
  it('sait afficher le texte de chaque carte, sans balise oubliée', () => {
    for (const c of Object.values(CARDS)) for (const lang of ['fr', 'en'] as const) for (const k of tokenize(describeCard({ id: c.id, up: false }, lang))) if (k.t === 'text') expect(k.v, c.id).not.toMatch(/\*\*|\{\w+:/);
  });
});

describe('art provisoire', () => {
  const clean = (svg: string, id: string): void => { expect(svg.length, id).toBeGreaterThan(100); expect(svg, id).not.toMatch(/NaN|undefined|null/); };
  it('dessine chaque tank avec un canon dans le cadre', () => {
    for (const d of [...Object.values(ENEMIES), ...Object.values(TANKS)]) {
      const art = drawTank(d.look, d.id, 'u', true);
      clean(art.markup, d.id);
      expect(art.muzzle.x, d.id).toBeGreaterThan(0.2); expect(art.muzzle.x, d.id).toBeLessThanOrEqual(1);
    }
  });
  it('illustre chaque carte, artefact et ravitaillement', () => {
    for (const c of Object.values(CARDS)) { clean(c.type === 'shot' ? shotArt(c, true, 'u') : c.type === 'maneuver' ? sprueArt(c, false) : c.type === 'system' ? planArt(c, true) : faultArt(c), c.id); expect(partsFor(c.effects, c.id).length).toBeGreaterThan(0); }
    for (const r of Object.values(RELICS)) clean(relicArt(r), r.id);
    for (const p of Object.values(POTIONS)) clean(potionArt(p), p.id);
    expect(Object.keys(EVENTS).length).toBeGreaterThan(0);
  });
  it('refuse une couleur qui n’est pas un hexadécimal', () => {
    expect(hex('red"/><script>')).toBe('#9aa1a3');
    expect(shade('#808080', 0.5)).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('lit le manifeste sans faire confiance à sa forme', () => {
    expect(parseManifest('non')).toEqual({ images: {}, music: {} });
    expect(parseManifest({ images: { 'card/a': { src: '/assets/a.webp', w: 10, h: 20 }, x: 3 }, music: { menu: { src: '/m.mp3', loopStart: 2 } } })).toEqual({ images: { 'card/a': { src: '/assets/a.webp', w: 10, h: 20 } }, music: { menu: { src: '/m.mp3', loopStart: 2 } } });
  });
});

describe('placement du terrain', () => {
  const sizes = [[1440, 610], [1024, 520], [844, 236], [390, 560]] as const;
  it.each(sizes)('%i × %i : 4 ennemis et 3 alliés tiennent sans sortir', (W, H) => {
    for (const foes of [[1], [0.74, 1.16], [0.88, 0.88, 0.88], [0.74, 1.16, 1, 0.88]]) for (const allies of [0, 3]) {
      const s = layoutStage(W, H, SIZE_SCALE.xl, allies, foes);
      expect(s.enemies).toHaveLength(foes.length); expect(s.allies).toHaveLength(allies);
      for (const u of [s.me, ...s.enemies]) { expect(u.w).toBeGreaterThan(50); expect(u.y).toBeGreaterThanOrEqual(0); expect(u.y + u.h).toBeLessThanOrEqual(H); expect(u.x + u.w * 0.9).toBeLessThanOrEqual(W); }
      for (const a of s.allies) { expect(a.h).toBeGreaterThanOrEqual(44); expect(a.y + a.h).toBeLessThanOrEqual(H + 1); }
      for (let i = 1; i < s.enemies.length; i++) expect(s.enemies[i]!.x).toBeGreaterThan(s.enemies[i - 1]!.x);
    }
  });
});

describe('animation du combat', () => {
  const start = (): { s: RunState; view: RunView } => {
    let s = createRun({ seed: 'web', difficulty: 0, players: [{ id: 'a', name: 'A', tank: 'casemate' }] }).state;
    s = applyAction(s, 'a', { t: 'vote', node: s.map.nodes.find((n) => n.floor === 1)!.id }).state;
    return { s, view: viewFor(s, 'a') };
  };
  it('les valeurs animées rejoignent toujours l’état du moteur', () => {
    let { s } = start();
    for (let step = 0; step < 60 && s.combat; step++) {
      const seat = s.combat.players[0]!, before = viewFor(s, 'a');
      const card = seat.hand.find((h) => { const c = CARDS[h.id]!; return typeof c.cost === 'number' && c.cost <= seat.energy; });
      const foe = s.combat.enemies.find((e) => e.alive)!;
      const r = applyAction(s, 'a', card ? { t: 'play', card: card.uid, ...(CARDS[card.id]!.target === 'enemy' && { target: foe.id }) } : { t: 'ready', on: true });
      s = r.state;
      if (!s.combat) break;
      const after = viewFor(s, 'a'), shown = toBeats(r.events).reduce((d, b) => applyBeat(d, b, after), dispOf(before)), real = dispOf(after);
      for (const [id, u] of Object.entries(real)) expect({ id, hp: shown[id]?.hp, plating: u.alive ? shown[id]?.plating : 0, armor: shown[id]?.armor, alive: shown[id]?.alive }).toEqual({ id, hp: u.hp, plating: u.plating, armor: u.armor, alive: u.alive });
    }
  });
  it('montre l’usure au moment du ricochet, une seule fois', () => {
    const seg = { from: 'p:a', facing: 'front', pen: 7, armor: 9, chance: 30, result: 'ricochet', dmg: 0, absorbed: 0, kill: false, why: 'aimed' } as const;
    const events: GameEvent[] = [{ e: 'shot', shooter: 'p:a', segments: [{ ...seg, to: 'e:1' }, { ...seg, from: 'e:1', to: 'e:2', why: 'bounce' }] }, { e: 'armor', unit: 'e:1', n: -1, reason: 'wear' }, { e: 'armor', unit: 'e:2', n: -1, reason: 'wear' }, { e: 'armor', unit: 'e:1', n: -2, reason: 'effect' }];
    const beats = toBeats(events);
    expect(beats.map((b) => b.e)).toEqual(['shot', 'armor']);
    const u = { hp: 10, maxHp: 10, plating: 0, armor: 9, statuses: {}, alive: true };
    const shot = beats[0]!;
    expect(shot.e === 'shot' && applyImpact({ 'e:1': u }, shot.segments[0]!)['e:1']?.armor).toBe(8);
  });
  it('relie chaque segment prévu à son point de départ', () => {
    // Deux branches de même probabilité : seul le moteur sait d'où part chacune.
    const base = { facing: 'flank', pen: 7, armor: 1, dmg: 5 } as const;
    const chain: Pick<ShotPreview, 'segments'> = { segments: [
      { ...base, from: 'p:a', to: 'e:1', chance: 50, reach: 100, why: 'aimed' }, { ...base, from: 'e:1', to: 'e:2', chance: 100, reach: 50, why: 'through' },
      { ...base, from: 'e:1', to: 'e:2', chance: 100, reach: 50, why: 'bounce' }, { ...base, from: 'e:2', to: 'e:2', chance: 80, reach: 28, why: 'bounce' },
    ] };
    expect(linkSegments(chain).map((n) => [n.from, n.loop])).toEqual([['p:a', false], ['e:1', false], ['e:1', false], ['e:2', true]]);
  });
  it('prévoit un tir depuis une vue de joueur', () => {
    const { view } = start(), me = view.combat!.players[0]!, shot = me.hand.find((c) => CARDS[c.id]!.type === 'shot' && CARDS[c.id]!.target === 'enemy');
    if (shot) expect(previewShot(view, 'a', shot.uid, view.combat!.enemies[0]!.id)?.segments[0]?.why).toBe('aimed');
  });
});

describe('adresses', () => {
  it('reconnaît un lien d’invitation', () => {
    expect(lobbyCode('/j/k7pq4n')).toBe('K7PQ4N');
    expect(lobbyCode('/j/../admin')).toBeNull();
    expect(lobbyCode('/play')).toBeNull();
  });
});
