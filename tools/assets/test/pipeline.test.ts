import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { imageAssets, matcher, musicAssets, sampleOf } from '../src/catalog.ts';
import { check, pick, setReference } from '../src/commands.ts';
import { createCtx, pathsIn, withLock, type Ctx } from '../src/context.ts';
import { composeMusic, fetchResults, localTakes, status, submitImages, upscaleBackgrounds } from '../src/jobs.ts';
import { at, str } from '../src/json.ts';
import { publish } from '../src/publish.ts';
import { sheet } from '../src/sheet.ts';
import { FakeGoogle, KEY_B64 } from './fake-google.ts';

const ALL = imageAssets(), byKey = (...keys: string[]): typeof ALL => keys.map((k) => { const a = ALL.find((x) => x.key === k); if (!a) throw new Error(k); return a; });
const FEW = byKey('card/casemate-tir', 'enemy/moustique', 'tank/billard', 'relic/billard-craie', 'bg/1-combat');

let google: FakeGoogle, root: string, log: string[];
const open = (env: Record<string, string> = {}, dir = root): Ctx => createCtx({
  paths: pathsIn(join(dir, 'tool'), join(dir, 'public/assets')), assets: ALL, tracks: musicAssets(), env: { GCP_SA_KEY_B64: KEY_B64, ...env },
  out: (s) => log.push(s), endpoints: google.endpoints, sleep: () => Promise.resolve(),
});
const send = (ctx: Ctx, assets = FEW, variants = 1): Promise<void> => submitImages(ctx, assets, { variants, label: 'essai', yes: true });
const jobId = (): string => google.jobs.at(-1)?.id ?? '';

beforeEach(async () => { google = await new FakeGoogle().start(); root = mkdtempSync(join(tmpdir(), 'am-assets-')); log = []; });
afterEach(async () => { await google.stop(); rmSync(root, { recursive: true, force: true }); });

describe('flux complet', () => {
  it('du devis à la publication, avec des résultats dans le désordre', async () => {
    const ctx = open();
    await submitImages(ctx, FEW, { variants: 2, label: 'essai', yes: false });
    expect(log.join('\n')).toContain('10 images pour 5 sujets');
    expect(google.calls).toEqual([]); // le devis n'appelle personne
    expect(existsSync(ctx.paths.ledger)).toBe(false);

    await send(ctx, FEW, 2);
    const create = google.bodies.find((b) => b.path === 'batchPredictionJobs')?.body;
    expect(str(create, 'model')).toBe('publishers/google/models/gemini-nano-banana-3');
    const input = [...google.objects].find(([k]) => k.endsWith('input.jsonl'))?.[1].toString() ?? '';
    const requests = input.trim().split('\n').map((l) => at(JSON.parse(l), 'request'));
    expect(requests).toHaveLength(10);
    for (const r of requests) {
      expect(str(r, 'contents', 0, 'role')).toBe('user');
      expect(at(r, 'generationConfig', 'responseModalities')).toEqual(['IMAGE']);
      for (const banned of ['temperature', 'topP', 'topK', 'seed']) expect(at(r, 'generationConfig', banned)).toBeUndefined();
      expect(at(r, 'generationConfig', 'imageConfig', 'imageSize')).toBeUndefined(); // 1K imposé en lot
    }
    expect(ctx.ledger.entries[0]).toMatchObject({ id: 'b001', status: 'sent', job: '9000' });

    await fetchResults(ctx);
    expect(log.at(-1)).toContain('en file d’attente');
    await google.finish(jobId());
    await fetchResults(ctx);
    for (const a of FEW) expect(localTakes(ctx, a.key).map((t) => t.take)).toHaveLength(2);
    // 10 images : 400 jetons lus, 1120 d'image, 800 de réflexion chacune. Le doublon ne compte pas.
    expect(ctx.ledger.committed()).toBeCloseTo(10 * (400 * 0.75 + 1120 * 15 + 800 * 3.75) / 1e6, 5);

    // Chaque résultat est rangé sous le bon sujet : les tanks et ennemis sont détourés, la carte non.
    expect(localTakes(ctx, 'enemy/moustique')[0]?.ext).toBe('png');
    expect(localTakes(ctx, 'card/casemate-tir')[0]?.ext).toBe('jpg');

    await expect(pick(ctx, ['enemy/moustique=b009-1'], {})).rejects.toThrow('Prises présentes');
    const enemy = localTakes(ctx, 'enemy/moustique')[1]?.take ?? '';
    await pick(ctx, [`enemy/moustique=${enemy}:flip`], {});
    await pick(ctx, [], { auto: true });
    const files = await sheet(ctx, matcher(undefined), { png: true });
    expect(files.map((f) => f.split('/').at(-1))).toEqual(['planche.html', 'planche-1.png']);
    expect(readFileSync(files[0] ?? '', 'utf8')).toContain('name="enemy/moustique"');

    const manifest = await publish(ctx);
    expect(Object.keys(manifest.images).sort()).toEqual(FEW.map((a) => a.key).sort());
    const shown = manifest.images['enemy/moustique'];
    expect(shown?.src).toMatch(/^\/assets\/enemy\/moustique\.[0-9a-f]{8}\.webp$/);
    expect((shown?.w ?? 0) / (shown?.h ?? 1)).toBeCloseTo((1248 * 0.8) / (832 * 0.5), 1); // rogné au sujet
    expect(manifest.images['card/casemate-tir']).toMatchObject({ w: 640, h: 480 });
    expect(manifest.images['relic/billard-craie']).toMatchObject({ w: 256, h: 256 });
    expect(manifest.images['bg/1-combat']).toMatchObject({ w: 1344, h: 756 }); // non agrandi : pas d'étirement
    for (const i of Object.values(manifest.images)) {
      const meta = await sharp(join(root, 'public', i.src)).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(['webp', i.w, i.h]);
    }

    // Idempotence : republier ne change rien ; redemander la même chose n'envoie rien.
    const before = readdirSync(join(root, 'public/assets'), { recursive: true }).sort();
    expect(await publish(ctx)).toEqual(manifest);
    expect(readdirSync(join(root, 'public/assets'), { recursive: true }).sort()).toEqual(before);
    await send(ctx, FEW, 2);
    expect(google.jobs).toHaveLength(1);
    expect(log.at(-1)).toContain('Rien à demander');
  });

  it('une image refusée est signalée, non facturée comme image, et redemandée seule', async () => {
    const ctx = open();
    await send(ctx);
    await google.finish(jobId(), { blocked: (t) => t.includes('brick-red plastic model tank'), drop: (t) => t.includes('billiard chalk') });
    await fetchResults(ctx);
    expect(ctx.ledger.entries[0]?.failed).toEqual({ 'enemy/moustique 1': 'refusée par le filtre de sécurité', 'relic/billard-craie 1': 'absent des résultats' });
    await send(ctx);
    expect(ctx.ledger.entries[1]?.items.map((i) => i.split(' ').slice(0, 2).join(' '))).toEqual(['enemy/moustique 2', 'relic/billard-craie 2']);
  });

  it('un lot annulé garde ce qui a été fait', async () => {
    const ctx = open();
    await send(ctx);
    await google.finish(jobId(), { drop: (t) => !t.includes('twigs') && !t.includes('brick-red'), state: 'JOB_STATE_CANCELLED' });
    await fetchResults(ctx);
    expect(localTakes(ctx, 'enemy/moustique')).toHaveLength(1);
    expect(ctx.ledger.entries[0]?.failed?.['bg/1-combat 1']).toBe('lot annulé');
  });

  it('une référence de style accompagne les requêtes et invalide les anciennes prises', async () => {
    const ctx = open(), few = byKey('enemy/moustique');
    await send(ctx, few);
    await google.finish(jobId());
    await fetchResults(ctx);
    await pick(ctx, [], { auto: true });
    await setReference(ctx, ['enemy', 'enemy/moustique']);
    await send(ctx, few);
    const inputs = [...google.objects].filter(([k]) => k.endsWith('input.jsonl')).map(([, v]) => v.toString());
    expect(inputs.some((i) => i.includes('gs://projet-test-angle-mort/angle-mort/refs/'))).toBe(true);
    await google.finish(jobId());
    await fetchResults(ctx);
    expect(localTakes(ctx, 'enemy/moustique').map((t) => t.take)).toEqual(['b001-1', 'b002-1']);
  });
});

describe('plafond', () => {
  it('refuse tout envoi qui dépasserait le budget, et n’écrit ni n’envoie rien', async () => {
    const ctx = open({ ASSETS_BUDGET_USD: '0.05' });
    await expect(send(ctx)).rejects.toThrow('Plafond atteint');
    expect(google.jobs).toHaveLength(0);
    expect(ctx.ledger.entries).toHaveLength(0);
  });
  it('ne se relève pas au-dessus de 100 $', () => {
    expect(open({ ASSETS_BUDGET_USD: '5000' }).ledger.cap).toBe(100);
    expect(open({ ASSETS_BUDGET_USD: '12,5' }).ledger.cap).toBe(12.5);
  });
  it('tient compte des lots en cours et des dépenses d’une exécution précédente', async () => {
    await send(open({ ASSETS_BUDGET_USD: '0.2' }));
    const later = open({ ASSETS_BUDGET_USD: '0.2' });
    expect(later.ledger.committed()).toBeGreaterThan(0.1);
    await expect(submitImages(later, FEW, { variants: 3, label: 'x', yes: true })).rejects.toThrow('Plafond atteint');
  });
  it('refuse de repartir de zéro si le registre est abîmé', () => {
    mkdirSync(join(root, 'tool'), { recursive: true });
    writeFileSync(join(root, 'tool/ledger.json'), '{ "entries": [');
    expect(() => open()).toThrow('Registre de dépenses illisible');
  });
});

describe('reprise', () => {
  it('réponse perdue après la création du lot : retrouvé, jamais envoyé deux fois', async () => {
    const ctx = open();
    google.fail(/^POST .*batchPredictionJobs$/, 'drop', { after: true });
    await send(ctx);
    expect(ctx.ledger.entries[0]).toMatchObject({ status: 'sent', job: '9000' });
    expect(google.count(/^POST .*batchPredictionJobs$/)).toBe(1);
  });
  it('lot jamais parti : le budget est rendu après vérification', async () => {
    const ctx = open();
    google.fail(/^POST .*batchPredictionJobs$/, 503);
    await expect(send(ctx)).rejects.toThrow('Impossible de savoir');
    expect(ctx.ledger.committed()).toBeGreaterThan(0);
    const entry = ctx.ledger.entries[0];
    if (entry) entry.at = new Date(Date.now() - 3_600_000).toISOString();
    ctx.ledger.save();
    const later = open();
    await status(later);
    expect(later.ledger.entries[0]?.status).toBe('void');
    expect(later.ledger.committed()).toBe(0);
  });
  it('refus net de Google : rien n’est compté', async () => {
    const ctx = open();
    google.fail(/^POST .*batchPredictionJobs$/, 403);
    await expect(send(ctx)).rejects.toThrow('403');
    expect(ctx.ledger.entries[0]?.status).toBe('void');
  });
  it('téléchargement coupé : reprend à la ligne interrompue', async () => {
    const ctx = open();
    await send(ctx, FEW, 2);
    await google.finish(jobId());
    google.cutAt = [30_000, 9_000];
    await fetchResults(ctx);
    expect(google.ranges.length).toBeGreaterThan(0);
    for (const a of FEW) expect(localTakes(ctx, a.key)).toHaveLength(2);
    expect(ctx.ledger.entries[0]?.failed).toBeUndefined();
  });
  it('nouvelle machine : les prises payées reviennent du seau sans nouvelle dépense', async () => {
    const ctx = open();
    await send(ctx);
    await google.finish(jobId());
    await fetchResults(ctx);
    await composeMusic(ctx, musicAssets().slice(0, 1), { variants: 1, yes: true });
    const spent = ctx.ledger.committed(), other = join(root, 'autre');
    cpSync(ctx.paths.ledger, join(other, 'tool/ledger.json'), { recursive: true });
    const fresh = open({}, other);
    await fetchResults(fresh, { again: true });
    expect(localTakes(fresh, 'enemy/moustique')).toHaveLength(1);
    expect(localTakes(fresh, 'music/menu').map((t) => t.take)).toEqual(['m002-1']);
    expect(fresh.ledger.committed()).toBe(spent);
  });
  it('jeton expiré en route : redemandé une fois', async () => {
    const ctx = open();
    await ctx.google().canListBatches();
    google.goodToken = 'ya29.autre';
    await ctx.google().canListBatches();
    expect(google.tokens).toBe(2);
  });
  it('une seule commande à la fois ; le verrou d’un processus mort est repris', async () => {
    const work = join(root, 'tool/work');
    await withLock(work, async () => { await expect(withLock(work, () => Promise.resolve(1))).rejects.toThrow('Une autre commande'); });
    writeFileSync(join(work, '.lock'), '99999999');
    expect(await withLock(work, () => Promise.resolve(1))).toBe(1);
  });
});

describe('musique et agrandissement', () => {
  it('compose, publie avec boucle, et ne repaie pas un morceau existant', async () => {
    const ctx = open(), two = musicAssets().slice(0, 2);
    await composeMusic(ctx, two, { variants: 1, yes: true });
    expect(ctx.ledger.committed()).toBeCloseTo(0.16, 6);
    expect(str(google.bodies.find((b) => b.path === 'interactions')?.body, 'model')).toBe('lyria-3-pro-preview');
    await composeMusic(ctx, two, { variants: 1, yes: true });
    expect(google.count(/interactions$/)).toBe(2);
    const file = join(root, 'choix.txt');
    writeFileSync(file, 'music/menu=m001-1:loop=0.5-1.5\nmusic/map-1=m002-1\n');
    await pick(ctx, [], { from: file });
    const { music } = await publish(ctx);
    expect(music.menu).toMatchObject({ loopStart: 0.5, loopEnd: 1.5 });
    expect(music['map-1']?.src).toMatch(/^\/assets\/music\/map-1\.[0-9a-f]{8}\.mp3$/);
  });
  it('réponse perdue : compté par prudence, jamais rejoué tout seul', async () => {
    const ctx = open();
    google.fail(/interactions$/, 'drop');
    await composeMusic(ctx, musicAssets().slice(0, 1), { variants: 1, yes: true });
    expect(google.count(/interactions$/)).toBe(1);
    expect(ctx.ledger.committed()).toBeCloseTo(0.08, 6);
    expect(ctx.ledger.entries[0]?.failed).toBeDefined();
  });
  it('refus d’accès : rien de compté, arrêt immédiat', async () => {
    const ctx = open();
    google.fail(/interactions$/, 403);
    await expect(composeMusic(ctx, musicAssets(), { variants: 1, yes: true })).rejects.toThrow('Arrêt');
    expect(google.count(/interactions$/)).toBe(1);
    expect(ctx.ledger.committed()).toBe(0);
  });
  it('agrandit les décors choisis, une seule fois', async () => {
    const ctx = open(), bg = byKey('bg/1-combat');
    await submitImages(ctx, bg, { variants: 1, label: 'x', yes: true, online: true });
    await pick(ctx, [], { auto: true });
    await upscaleBackgrounds(ctx, { yes: true }, matcher(undefined));
    expect(ctx.picks.picks.get('bg/1-combat')?.take).toBe('u002-1');
    const upscale = google.bodies.filter((b) => b.path.endsWith(':generateContent')).at(-1)?.body;
    expect(at(upscale, 'generationConfig', 'imageConfig')).toMatchObject({ task: 'UPSCALE', imageSize: '2K' });
    expect(JSON.stringify(upscale)).not.toContain('"text"'); // Google refuse un texte avec UPSCALE
    await upscaleBackgrounds(ctx, { yes: true }, matcher(undefined));
    expect(google.count(/:generateContent$/)).toBe(2);
    expect((await publish(ctx)).images['bg/1-combat']).toMatchObject({ w: 1920, h: 1080 });
  });
});

describe('check', () => {
  it('valide un accès complet sans rien dépenser', async () => {
    const ctx = open();
    expect(await check(ctx)).toBe(true);
    expect(google.count(/generateContent|interactions|POST .*batchPredictionJobs$/)).toBe(0);
  });
  it('dit quoi faire quand il manque un droit, sans montrer de jeton', async () => {
    google.permissions = ['storage.objects.get'];
    google.fail(/countTokens/, 403);
    expect(await check(open())).toBe(false);
    const text = log.join('\n');
    expect(text).toContain('il manque storage.objects.create');
    expect(text).toContain('gcloud services enable aiplatform.googleapis.com --project=projet-test');
    expect(text).not.toContain('ya29.');
  });
});

it('la planche test couvre toutes les familles en 12 images', () => {
  const sample = sampleOf(ALL);
  expect(sample).toHaveLength(12);
  expect(new Set(sample.map((a) => a.family)).size).toBe(7);
});
