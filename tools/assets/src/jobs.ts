/** Envoi, suivi et récupération des images et des musiques. */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promptHash, promptOf, trackHash, type Asset } from './catalog.ts';
import type { Ctx } from './context.ts';
import { messageOf, UserError } from './errors.ts';
import { writeAtomic } from './files.ts';
import { jobEnded, type BatchJob } from './google.ts';
import { AmbiguousError } from './http.ts';
import { list, num, str } from './json.ts';
import { failKey, imageEstimate, itemsOf, Ledger, MUSIC_USD, takeId, UPSCALE_USD, usageCost, usd, type Entry, type Item, type Kind } from './ledger.ts';
import { mp3Seconds } from './mp3.ts';
import type { TrackDef } from './music.ts';
import { imageRequest, readBatchLine, readResponse, requestKey, type ImageResult, type RefPart } from './results.ts';

const CLOUD = 'angle-mort';
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', mp3: 'audio/mpeg' };
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n > 1 ? many : one}`;

// ─── Fichiers bruts : work/raw/<clé>/<prise>.<ext> ────────────────────────────────────────────────
export const takePath = (ctx: Ctx, key: string, take: string, ext: string): string => join(ctx.paths.raw, key, `${take}.${ext}`);
/** Prises présentes sur le disque, de la plus ancienne à la plus récente. */
export function localTakes(ctx: Ctx, key: string): { take: string; path: string; ext: string }[] {
  const dir = join(ctx.paths.raw, key);
  if (!existsSync(dir)) return [];
  const order = (t: string): number => { const [a = '', b = ''] = t.slice(1).split('-'); return Number(a) * 1000 + Number(b); };
  return readdirSync(dir).flatMap((f) => { const m = /^([a-z]\d+-\d+)\.(png|jpg|mp3)$/.exec(f); return m?.[1] && m[2] ? [{ take: m[1], path: join(dir, f), ext: m[2] }] : []; })
    .sort((a, b) => order(a.take) - order(b.take));
}

// ─── Préparation ──────────────────────────────────────────────────────────────────────────────────
const refsFor = (ctx: Ctx, a: Asset): RefPart[] => ctx.picks.refsOf(a.family).map((r) => ({ uri: ctx.google().uri(r.object), mime: r.mime }));
export const hashFor = (ctx: Ctx, a: Asset): string => promptHash(a, ctx.picks.refsOf(a.family).map((r) => r.object));

interface Planned { asset: Asset; item: Item }
/** Ce qu'il manque pour que chaque sujet ait `variants` prises (ou `variants` de plus avec `more`). */
export function planImages(ctx: Ctx, assets: Asset[], variants: number, more = false): Planned[] {
  return assets.flatMap((asset) => {
    const hash = hashFor(ctx, asset), have = more ? ctx.ledger.takes(asset.key, hash).length : 0;
    return ctx.ledger.missing(asset.key, hash, have + variants).map((item) => ({ asset, item }));
  });
}
export const planCost = (ctx: Ctx, kind: 'batch' | 'online', plan: Planned[]): number =>
  plan.reduce((s, p) => s + imageEstimate(kind, promptOf(p.asset, p.item.n).length, ctx.picks.refsOf(p.asset.family).length), 0);

/** Affiche l'estimation. Sans `yes`, s'arrête là : aucune commande ne dépense sans accord explicite. */
function confirm(ctx: Ctx, kind: Kind, what: string, cost: number, yes: boolean): boolean {
  const { ledger, out } = ctx;
  out(`${what} : environ ${usd(cost)}. Déjà engagé : ${usd(ledger.committed())} sur ${usd(ledger.cap)}.`);
  ledger.assertAffordable(kind, cost);
  if (!yes) out('Rien n’a été envoyé. Ajoutez --yes pour lancer.');
  return yes;
}

// ─── Lots d'images ────────────────────────────────────────────────────────────────────────────────
export async function submitImages(ctx: Ctx, assets: Asset[], o: { variants: number; label: string; yes: boolean; more?: boolean; online?: boolean }): Promise<void> {
  if (o.yes) await reconcile(ctx);
  const plan = planImages(ctx, assets, o.variants, o.more), kind = o.online ? 'online' : 'batch';
  if (!plan.length) return ctx.out(`Rien à demander : ${plural(assets.length, 'sujet')} déjà servi${assets.length > 1 ? 's' : ''} (${plural(o.variants, 'prise')} chacun, en cours ou obtenue). --more pour en ajouter.`);
  const cost = planCost(ctx, kind, plan);
  if (!confirm(ctx, kind, `${plural(plan.length, 'image')} pour ${plural(new Set(plan.map((p) => p.asset.key)).size, 'sujet')}, ${o.online ? 'en ligne (plein tarif)' : 'en lot (-50 %)'}`, cost, o.yes)) return;
  if (o.online) return onlineImages(ctx, plan, o.label);

  const google = ctx.google();
  const rows = plan.map((p) => ({ item: p.item, request: imageRequest(p.asset, p.item.n, refsFor(ctx, p.asset)) }));
  const keys = rows.map((r) => requestKey(r.request));
  if (new Set(keys).size !== keys.length) throw new UserError('Deux requêtes du lot ont le même texte : leurs résultats seraient impossibles à distinguer. Rien n’a été envoyé.');
  const dir = `${CLOUD}/batch/${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}`;
  // Les fichiers partent d'abord (gratuit), puis le budget est bloqué, puis le lot est créé.
  await google.upload(`${dir}/items.json`, JSON.stringify(rows.map((r, i) => ({ text: keys[i], ...r.item }))), 'application/json');
  await google.upload(`${dir}/input.jsonl`, `${rows.map((r) => JSON.stringify({ request: r.request })).join('\n')}\n`, 'application/jsonl');
  const entry = ctx.ledger.reserve({ kind: 'batch', label: o.label, items: plan.map((p) => p.item), estimate: cost, dir });
  try {
    attach(ctx, entry, await google.createBatch({ displayName: dir.replaceAll('/', '-'), input: `${dir}/input.jsonl`, outputPrefix: `${dir}/out/` }));
  } catch (e) {
    if (!(e instanceof AmbiguousError)) {
      ctx.ledger.settle(entry, { status: 'void', note: messageOf(e).slice(0, 200) });
      throw e;
    }
    ctx.out(`Réponse perdue (${messageOf(e)}). Vérification de l’envoi...`);
    await ctx.sleep(5000);
    await reconcile(ctx);
    if (entry.status !== 'sent') throw new UserError(`Impossible de savoir si le lot ${entry.id} est parti. Relancez « status » dans quelques minutes : il sera retrouvé ou annulé. N’envoyez rien d’autre avant.`);
  }
  ctx.out(`Lot ${entry.id} envoyé. Google le traite en général en moins de 24 h (jusqu’à 72 h d’attente en période chargée). Suite : « status », puis « fetch ».`);
  ctx.out('Enregistrez tools/assets/ledger.json dans git : c’est lui qui permet de retrouver ce lot depuis une autre machine.');
}
function attach(ctx: Ctx, entry: Entry, job: BatchJob): void { ctx.ledger.settle(entry, { status: 'sent', job: job.id }); }

const GRACE_MS = 5 * 60_000;
/** Reprend les envois coupés au mauvais moment, pour n'en perdre aucun et n'en payer aucun deux fois. */
export async function reconcile(ctx: Ctx): Promise<void> {
  for (const e of ctx.ledger.entries.filter((x) => x.status === 'reserved')) {
    if (e.kind !== 'batch') {
      // Appel direct interrompu : Google l'a peut-être facturé, on le compte.
      ctx.ledger.settle(e, { status: 'done', actualUsd: e.reservedUsd, failed: Object.fromEntries(itemsOf(e).map((i) => [failKey(i), 'appel interrompu'])), note: 'interrompu, compté par prudence' });
      continue;
    }
    const job = e.dir ? await ctx.google().findBatch(e.dir.replaceAll('/', '-')) : null;
    if (job) { attach(ctx, e, job); ctx.out(`Lot ${e.id} retrouvé chez Google.`); }
    else if (Date.now() - Date.parse(e.at) > GRACE_MS) { ctx.ledger.settle(e, { status: 'void', note: 'jamais arrivé chez Google' }); ctx.out(`Lot ${e.id} jamais parti : réservation annulée.`); }
  }
}

const DONE = 'JOB_STATE_SUCCEEDED';
const STATES: Record<string, string> = {
  JOB_STATE_QUEUED: 'en file d’attente', JOB_STATE_PENDING: 'en file d’attente', JOB_STATE_RUNNING: 'en cours', JOB_STATE_SUCCEEDED: 'terminé', JOB_STATE_PARTIALLY_SUCCEEDED: 'terminé en partie',
  JOB_STATE_FAILED: 'en échec', JOB_STATE_CANCELLING: 'annulation en cours', JOB_STATE_CANCELLED: 'annulé', JOB_STATE_EXPIRED: 'expiré', JOB_STATE_PAUSED: 'en pause',
};
export async function status(ctx: Ctx): Promise<void> {
  await reconcile(ctx);
  for (const e of ctx.ledger.entries) {
    const n = e.items.length, lost = Object.keys(e.failed ?? {}).length, head = `${e.id}  ${e.label}, ${plural(n, 'élément')}`;
    if (e.status === 'void') ctx.out(`${head} : annulé, rien de facturé${e.note ? ` (${e.note})` : ''}`);
    else if (e.status === 'done') ctx.out(`${head} : ${n - lost} obtenus${lost ? `, ${lost} perdus` : ''}, ${usd(e.actualUsd ?? e.reservedUsd)}`);
    else if (e.status === 'reserved') ctx.out(`${head} : envoi à confirmer, relancez « status » dans quelques minutes`);
    else {
      const job = await ctx.google().getBatch(e.job ?? '');
      ctx.out(`${head} : ${STATES[job.state] ?? job.state}${job.ok || job.failed ? `, ${job.ok} faits, ${job.failed} en erreur` : ''}${job.error ? ` (${job.error})` : ''}${jobEnded(job.state) ? '. Lancez « fetch ».' : ''}`);
    }
  }
  if (!ctx.ledger.entries.length) ctx.out('Aucun envoi pour l’instant.');
  ctx.out(`Budget : ${usd(ctx.ledger.committed())} engagés sur ${usd(ctx.ledger.cap)}, reste ${usd(ctx.ledger.remaining())}.`);
}
export async function cancel(ctx: Ctx, id: string): Promise<void> {
  const e = ctx.ledger.entries.find((x) => x.id === id);
  if (!e?.job || e.status !== 'sent') throw new UserError(`${id} n’est pas un lot en cours (voir « status »).`);
  await ctx.google().cancelBatch(e.job);
  ctx.out(`Annulation demandée pour ${id}. Les images déjà faites restent dues : récupérez-les avec « fetch ».`);
}

export async function fetchResults(ctx: Ctx, o: { wait?: boolean; again?: boolean } = {}): Promise<void> {
  await reconcile(ctx);
  for (;;) {
    let pending = 0;
    for (const e of ctx.ledger.entries.filter((x) => x.status === 'sent')) {
      const job = await ctx.google().getBatch(e.job ?? '');
      if (jobEnded(job.state)) await collect(ctx, e, job.state, job.error);
      else { pending++; ctx.out(`Lot ${e.id} : ${STATES[job.state] ?? job.state}.`); }
    }
    if (!pending || !o.wait) {
      if (!pending) ctx.out('Aucun lot en attente.');
      break;
    }
    await ctx.sleep(60_000);
  }
  if (o.again) await restore(ctx);
}

/** Range les images d'un lot terminé. Peut être relancé sans risque : ce qui est déjà écrit est sauté. */
async function collect(ctx: Ctx, e: Entry, state: string, error?: string): Promise<void> {
  const google = ctx.google(), dir = e.dir ?? '', byText = new Map<string, Item>();
  for (const row of list(JSON.parse((await google.read(`${dir}/items.json`)).toString('utf8')))) {
    const text = str(row, 'text'), key = str(row, 'key'), n = num(row, 'n'), hash = str(row, 'hash');
    if (text && key && n !== undefined && hash !== undefined) byText.set(text, { key, n, hash });
  }
  const got = new Set<string>(), failed: Record<string, string> = {}, each = e.reservedUsd / Math.max(1, e.items.length);
  let cost = 0, strangers = 0;
  for (const file of (await google.listObjects(`${dir}/out/`)).filter((f) => f.endsWith('.jsonl'))) {
    for await (const line of google.lines(file)) {
      if (!line.trim()) continue;
      const row = readBatchLine(line), item = row && byText.get(row.key);
      if (!row || !item) { strangers++; continue; }
      const id = failKey(item);
      if (got.has(id)) continue; // même ligne présente dans deux fichiers de sortie
      if (row.image) { await store(ctx, e, item, row); got.add(id); delete failed[id]; } else failed[id] = row.error ?? 'réponse sans image';
      cost += usageCost('batch', row.usage) ?? (row.image ? each : 0);
    }
  }
  for (const i of itemsOf(e)) if (!got.has(failKey(i))) failed[failKey(i)] ??= error ?? (state === DONE ? 'absent des résultats' : `lot ${STATES[state] ?? state}`);
  const lost = Object.keys(failed).length;
  if (e.status === 'sent') ctx.ledger.settle(e, { status: 'done', actualUsd: cost, failed });
  ctx.out(`Lot ${e.id} : ${plural(got.size, 'image rangée', 'images rangées')}, ${lost} sans résultat, coût réel ${usd(e.actualUsd ?? cost)}.`);
  for (const [k, why] of Object.entries(failed).slice(0, 10)) ctx.out(`  ${k.replace(' ', ' prise ')} : ${why}`);
  if (lost) ctx.out('  Relancez la même commande « submit » pour redemander ce qui manque.');
  if (strangers) ctx.out(`  Attention : ${plural(strangers, 'ligne')} du résultat impossible${strangers > 1 ? 's' : ''} à rattacher.`);
}
async function store(ctx: Ctx, e: Entry, item: Item, r: ImageResult): Promise<string> {
  if (!r.image) throw new Error('aucune image à ranger');
  const path = takePath(ctx, item.key, takeId(e, item), r.image.ext);
  if (existsSync(path)) return path;
  const data = 'data' in r.image ? r.image.data : await ctx.google().read(r.image.uri.replace(/^gs:\/\/[^/]+\//, ''));
  writeAtomic(path, data);
  return path;
}

/** Retélécharge ce qui a déjà été payé mais manque sur ce disque (nouvelle machine, dossier work effacé). */
async function restore(ctx: Ctx): Promise<void> {
  const absent = (e: Entry): Item[] => itemsOf(e).filter((i) => !e.failed?.[failKey(i)] && !localTakes(ctx, i.key).some((t) => t.take === takeId(e, i)));
  for (const e of ctx.ledger.entries.filter((x) => x.status === 'done' && absent(x).length)) {
    if (e.kind === 'batch') { await collect(ctx, e, DONE); continue; }
    for (const i of absent(e)) for (const name of await ctx.google().listObjects(`${CLOUD}/takes/${i.key}/${takeId(e, i)}.`)) {
      writeAtomic(join(ctx.paths.raw, i.key, name.split('/').at(-1) ?? ''), await ctx.google().read(name));
      ctx.out(`${i.key} ${takeId(e, i)} : retéléchargé.`);
    }
  }
}

// ─── Appels directs payants : image en ligne, agrandissement, musique ─────────────────────────────
/** Réserve, appelle, range, solde. Un résultat incertain est compté comme payé et n'est jamais rejoué en silence. */
async function paid(ctx: Ctx, kind: Exclude<Kind, 'batch'>, label: string, item: Item, estimate: number, run: (e: Entry) => Promise<{ path: string; cost?: number }>): Promise<string> {
  const e = ctx.ledger.reserve({ kind, label, items: [item], estimate });
  try {
    const r = await run(e);
    ctx.ledger.settle(e, { status: 'done', actualUsd: r.cost ?? estimate });
    // Copie de secours dans le seau : le dossier work n'est pas versionné.
    const ext = r.path.split('.').at(-1) ?? '';
    await ctx.google().upload(`${CLOUD}/takes/${item.key}/${takeId(e, item)}.${ext}`, readBytes(r.path), MIME[ext] ?? 'application/octet-stream')
      .catch((err: unknown) => ctx.out(`  Copie de secours impossible : ${messageOf(err)}`));
    return r.path;
  } catch (err) {
    if (e.status === 'reserved') {
      const why = messageOf(err).slice(0, 200);
      if (err instanceof Refused) ctx.ledger.settle(e, { status: 'done', actualUsd: err.cost, failed: { [failKey(item)]: why } });
      else if (err instanceof AmbiguousError) ctx.ledger.settle(e, { status: 'done', actualUsd: e.reservedUsd, failed: { [failKey(item)]: why }, note: 'résultat incertain, compté par prudence' });
      else ctx.ledger.settle(e, { status: 'void', note: why });
    }
    throw err;
  }
}
/** Google a répondu, sans image : facturé selon les jetons annoncés. */
class Refused extends Error {
  readonly cost: number;
  constructor(message: string, cost: number) { super(message); this.cost = cost; }
}
const readBytes = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(path));

async function oneImage(ctx: Ctx, e: Entry, item: Item, request: object): Promise<{ path: string; cost?: number }> {
  const r = readResponse(await ctx.google().generate(request)), cost = usageCost('online', r.usage);
  if (!r.image) throw new Refused(r.error ?? 'réponse sans image', cost ?? 0);
  return { path: await store(ctx, e, item, r), ...(cost !== undefined && { cost }) };
}
async function onlineImages(ctx: Ctx, plan: Planned[], label: string): Promise<void> {
  let ok = 0;
  for (const { asset, item } of plan) {
    const cost = planCost(ctx, 'online', [{ asset, item }]);
    try {
      await paid(ctx, 'online', label, item, cost, (e) => oneImage(ctx, e, item, imageRequest(asset, item.n, refsFor(ctx, asset))));
      ok++;
      ctx.out(`${item.key} prise ${item.n} : reçue.`);
    } catch (e) {
      if (e instanceof UserError) throw e;
      ctx.out(`${item.key} prise ${item.n} : ${messageOf(e)}`);
      if (!(e instanceof Refused || e instanceof AmbiguousError)) throw new UserError('Arrêt : Google refuse la requête, inutile d’insister. Lancez « check ».');
    }
  }
  ctx.out(`${ok} sur ${plan.length} reçues. Suite : « sheet ».`);
}

export async function upscaleBackgrounds(ctx: Ctx, o: { only?: string; yes: boolean }, match: (key: string) => boolean): Promise<void> {
  if (o.yes) await reconcile(ctx);
  const todo = [...ctx.picks.picks].filter(([key, p]) => key.startsWith('bg/') && match(key) && !p.take.startsWith('u')).flatMap(([key, pick]) => {
    const src = localTakes(ctx, key).find((t) => t.take === pick.take);
    if (!src) ctx.out(`${key} : la prise ${pick.take} manque ici, lancez « fetch --again ».`);
    // L'empreinte d'un agrandissement est sa source : la même image n'est jamais agrandie deux fois.
    return src ? [{ key, pick, src, done: ctx.ledger.takes(key, `up:${pick.take}`)[0], item: ctx.ledger.missing(key, `up:${pick.take}`, 1)[0] }] : [];
  });
  const choose = (key: string, take: string, flip: boolean): void => { ctx.picks.picks.set(key, { take, ...(flip && { flip: true as const }) }); ctx.picks.save(); };
  for (const t of todo) if (t.done?.entry.status === 'done') { choose(t.key, takeId(t.done.entry, t.done.item), !!t.pick.flip); ctx.out(`${t.key} : déjà agrandi.`); }
  const left = todo.filter((t) => t.item);
  if (!left.length) return ctx.out('Aucun décor à agrandir (choisissez d’abord les décors avec « pick »).');
  if (!confirm(ctx, 'upscale', `Agrandissement 2K de ${plural(left.length, 'décor')}, en ligne`, left.length * UPSCALE_USD, o.yes)) return;
  for (const { key, pick, src, item } of left) {
    if (!item) continue;
    const request = {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: MIME[src.ext], data: Buffer.from(readBytes(src.path)).toString('base64') } }] }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K', imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: 95 } } },
    };
    try {
      const path = await paid(ctx, 'upscale', 'agrandissement 2K', item, UPSCALE_USD, (e) => oneImage(ctx, e, item, request));
      choose(key, path.split('/').at(-1)?.replace(/\.\w+$/, '') ?? pick.take, !!pick.flip);
      ctx.out(`${key} : agrandi et choisi.`);
    } catch (e) {
      if (e instanceof UserError) throw e;
      ctx.out(`${key} : ${messageOf(e)}`);
    }
  }
}

export async function composeMusic(ctx: Ctx, tracks: TrackDef[], o: { variants: number; yes: boolean; more?: boolean }): Promise<void> {
  if (o.yes) await reconcile(ctx);
  const plan = tracks.flatMap((track) => {
    const key = `music/${track.id}`, hash = trackHash(track), have = o.more ? ctx.ledger.takes(key, hash).length : 0;
    return ctx.ledger.missing(key, hash, have + o.variants).map((item) => ({ track, item }));
  });
  if (!plan.length) return ctx.out('Rien à composer : tous ces morceaux existent déjà. --more pour une autre version.');
  if (!confirm(ctx, 'music', `${plural(plan.length, 'morceau', 'morceaux')} avec Lyria 3 Pro, en ligne (pas de lot possible)`, plan.length * MUSIC_USD, o.yes)) return;
  for (const { track, item } of plan) {
    try {
      const path = await paid(ctx, 'music', `musique ${track.id}`, item, MUSIC_USD, async (e) => {
        const { audio, notes } = await ctx.google().compose(track.prompt);
        const out = takePath(ctx, item.key, takeId(e, item), 'mp3');
        writeAtomic(out, audio);
        if (notes) writeAtomic(out.replace(/mp3$/, 'txt'), `${notes}\n`);
        return { path: out };
      });
      const seconds = mp3Seconds(readBytes(path));
      ctx.out(`${item.key} : reçu, ${seconds ? `${Math.round(seconds)} s` : 'durée illisible, à écouter'}.`);
    } catch (e) {
      if (e instanceof UserError) throw e;
      ctx.out(`${item.key} : ${messageOf(e)}`);
      if (!(e instanceof AmbiguousError)) throw new UserError('Arrêt : Google refuse la requête, inutile d’insister. Lancez « check ».');
    }
  }
}
