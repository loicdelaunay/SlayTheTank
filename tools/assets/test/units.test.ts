import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { readServiceKey } from '../src/auth.ts';
import { imageAssets, matcher, musicAssets, promptHash, promptOf, RAW_MATERIAL, selectTracks } from '../src/catalog.ts';
import { redact } from '../src/errors.ts';
import { inspect, render } from '../src/images.ts';
import { imagePrice, usageCost, usd } from '../src/ledger.ts';
import { mp3Seconds } from '../src/mp3.ts';
import { parsePick } from '../src/picks.ts';
import { imageRequest, readBatchLine, requestKey } from '../src/results.ts';
import { FAMILIES, SPECS } from '../src/style.ts';
import { fakeImage, fakeMp3, KEY_B64, KEY_JSON, SECRET_PART } from './fake-google.ts';

describe('clé de service', () => {
  it('se lit en base64, coupée en lignes ou en JSON brut', () => {
    for (const raw of [KEY_B64, KEY_B64.replace(/(.{76})/g, '$1\n'), KEY_JSON]) expect(readServiceKey(raw).projectId).toBe('projet-test');
  });
  it('ne montre jamais son contenu dans une erreur', () => {
    const damaged = Buffer.from(KEY_JSON.replace('BEGIN PRIVATE', 'BEGIN PRIVAT')).toString('base64');
    for (const raw of [undefined, '', 'pas du base64 !', KEY_B64.slice(0, 900), damaged, Buffer.from('{"type":"authorized_user"}').toString('base64')]) {
      let message = '';
      try { readServiceKey(raw); } catch (e) { message = (e as Error).message; }
      expect(message).toMatch(/GCP_SA_KEY_B64/);
      expect(message).not.toContain(SECRET_PART);
    }
  });
  it('masque jetons et clés dans tout texte affiché', () => {
    const text = redact(`Bearer ya29.a0Af_x-1 ${KEY_JSON} eyJhbGciOi.eyJpc3Mi.c2ln`);
    expect(text).not.toMatch(/ya29|eyJ/);
    expect(text).not.toContain(SECRET_PART);
  });
});

describe('consignes', () => {
  const all = imageAssets();
  it('couvrent tout le contenu du jeu, sans doublon', () => {
    expect(new Set(all.map((a) => a.key)).size).toBe(all.length);
    for (const f of FAMILIES) expect(all.some((a) => a.family === f)).toBe(true);
    for (const a of all) expect(a.key).toMatch(/^[a-z]+\/[a-z0-9-]+$/);
  });
  it('portent les interdits, et respectent les règles de Google pour les fonds transparents', () => {
    for (const a of all) {
      const text = promptOf(a, 1);
      expect(text).toContain('never a real-world tank');
      expect(text).toContain('no national insignia');
      expect(text).toContain(a.subject.slice(0, 40).trim());
      if (SPECS[a.family].cutout) expect(text, a.key).not.toMatch(/checkerboard|(white|solid|plain) background/i);
    }
  });
  it('ne recouvrent pas de plastique ou de camouflage un ennemi dont la matière est le sujet', () => {
    for (const id of RAW_MATERIAL) {
      const a = all.find((x) => x.key === `enemy/${id}`);
      expect(a, id).toBeDefined();
      expect(a?.facts, id).not.toMatch(/grey plastic|camouflage|primer|paint colour/);
    }
    expect(all.find((x) => x.key === 'enemy/guetteur')?.facts).toContain('camouflage blotches'); // les maquettes peintes gardent le leur
  });
  it('donnent à l’écran-titre une seule lampe et un point fort, aux décors de jeu une scène vide', () => {
    const text = (key: string): string => { const a = all.find((x) => x.key === key); if (!a) throw new Error(key); return promptOf(a, 1); };
    expect(text('bg/1-title')).toContain('One strong focal point');
    expect(text('bg/1-title')).not.toMatch(/no strong focal point|green desk lamp|empty stage/);
    expect(text('bg/1-combat')).toContain('no strong focal point');
  });
  it('orientent les ennemis à gauche et les joueurs à droite', () => {
    for (const a of all) if (a.family === 'enemy' || a.family === 'tank') expect(promptOf(a, 1)).toContain(`pointing to the ${a.family === 'enemy' ? 'left' : 'right'} edge`);
  });
  it('donnent un texte différent à chaque requête, même pour 10 prises par sujet', () => {
    const keys = all.flatMap((a) => Array.from({ length: 10 }, (_, i) => requestKey(imageRequest(a, i + 1, []))));
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('changent d’empreinte avec le sujet ou les références', () => {
    const a = all[0];
    if (!a) throw new Error('aucun visuel');
    expect(promptHash({ ...a, subject: 'autre chose' })).not.toBe(promptHash(a));
    expect(promptHash(a, ['refs/1.png'])).not.toBe(promptHash(a));
  });
  it('existent pour les 16 pistes attendues par le jeu, toutes instrumentales et de moins de 184 s', () => {
    expect(musicAssets().map((t) => t.id)).toEqual(['menu', 'map-1', 'map-2', 'map-3', 'combat-1', 'combat-2', 'combat-3', 'elite', 'boss-1', 'boss-2', 'boss-3', 'shop', 'rest', 'event', 'victory', 'defeat']);
    for (const t of musicAssets()) { expect(t.prompt).toContain('instrumental'); expect(t.seconds).toBeLessThanOrEqual(184); }
  });
});

it('sélectionne par motif', () => {
  const hit = (p: string, k: string): boolean => matcher(p)(k);
  expect([hit('card', 'card/x'), hit('enemy/*, tank/*', 'tank/billard'), hit('card/casemate-*', 'card/casemate-tir'), hit('card', 'cardx/y'), hit('enemy/a', 'enemy/ab')]).toEqual([true, true, true, false, false]);
});

it('sélectionne les morceaux, avec ou sans « music/ »', () => {
  const ids = (p?: string): string[] => selectTracks(musicAssets(), p).map((t) => t.id);
  expect(ids('map-*')).toEqual(['map-1', 'map-2', 'map-3']);
  for (const p of ['boss-2', 'music/boss-2']) expect(ids(p)).toEqual(['boss-2']);
  for (const p of [undefined, 'music', 'music/*', '*']) expect(ids(p)).toHaveLength(16);
  expect(ids('menu, music/map-1')).toEqual(['menu', 'map-1']);
  expect(() => ids('inconnu')).toThrow('Aucun morceau');
});

it('comprend les choix', () => {
  expect(parsePick('enemy/moustique=b001-2:flip')).toEqual({ key: 'enemy/moustique', pick: { take: 'b001-2', flip: true } });
  expect(parsePick('music/menu=m004-1:loop=3.2-98')).toEqual({ key: 'music/menu', pick: { take: 'm004-1', loop: [3.2, 98] } });
  expect(parsePick('card/x=none').pick).toBeNull();
  for (const bad of ['card/x', 'card/../x=b001-1', 'card/x=b001-1:loop=9-3', 'card/x=b001-1:grand']) expect(() => parsePick(bad)).toThrow();
});

it('rapproche une ligne de lot dont Google a réordonné ou complété les champs', () => {
  const a = imageAssets()[0];
  if (!a) throw new Error('aucun visuel');
  const text = promptOf(a, 1);
  const line = JSON.stringify({ response: { candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { data: 'aGk=', mimeType: 'image/png' } }] } }] }, request: { contents: [{ parts: [{ fileData: null, text }], role: 'user' }] }, status: '' });
  expect(readBatchLine(line)).toMatchObject({ key: requestKey(imageRequest(a, 1, [])), image: { ext: 'png' } });
  expect(readBatchLine(JSON.stringify({ status: 'Bad Request: x', request: {}, response: {} }))?.error).toContain('Bad Request');
  expect(readBatchLine('{ coupé')).toBeNull();
});

it('calcule les coûts aux tarifs publiés', () => {
  expect(imagePrice('batch', 0, 0).likely).toBeCloseTo(0.0168 + 0.004, 4);
  expect(usageCost('online', { promptTokenCount: 0, candidatesTokenCount: 1120 })).toBeCloseTo(0.0336, 6);
  expect(usageCost('batch', {})).toBeUndefined();
  expect(usd(0.0213)).toBe('0,021 $');
});

it('mesure un MP3', () => {
  expect(mp3Seconds(fakeMp3())).toBeCloseTo(2, 1);
  expect(mp3Seconds(Buffer.from('ceci n’est pas du son'))).toBe(0);
});

describe('images', () => {
  it('repère un fond opaque, un sujet coupé et un mauvais format', async () => {
    expect(await inspect(await fakeImage('3:2', true), SPECS.enemy)).toMatchObject({ issues: [], blocking: false });
    expect(await inspect(await fakeImage('3:2', false), SPECS.enemy)).toMatchObject({ issues: ['fond opaque'], blocking: true });
    expect((await inspect(await fakeImage('1:1', false), SPECS.card)).issues[0]).toContain('format');
    const cut = await sharp(await fakeImage('3:2', true)).extract({ left: 200, top: 0, width: 1040, height: 693 }).png().toBuffer();
    expect((await inspect(cut, SPECS.enemy)).issues).toEqual(['sujet coupé au bord']);
  });
  it('rogne en ignorant un pixel isolé, et retourne sur demande', async () => {
    const left = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    const right = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 255, alpha: 1 } } }).png().toBuffer();
    const speck = await sharp({ create: { width: 1, height: 1, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    const src = await sharp({ create: { width: 1248, height: 832, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: left, left: 300, top: 400 }, { input: right, left: 500, top: 400 }, { input: speck, left: 5, top: 5 }]).png().toBuffer();
    const out = await render(src, SPECS.enemy, true);
    expect([out.w, out.h]).toEqual([400, 200]);
    const { data } = await sharp(out.data).raw().toBuffer({ resolveWithObject: true });
    expect((data[2] ?? 0) > (data[0] ?? 0)).toBe(true); // le bleu, à droite, est passé à gauche
  });
});
