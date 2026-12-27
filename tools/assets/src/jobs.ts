/** Envoi, suivi et récupération des images et des musiques. */
import { createHash, randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promptHash, promptOf, trackHash, type Asset } from './catalog.ts';
import type { Ctx } from './context.ts';
import { messageOf, UserError } from './errors.ts';
import { writeAtomic } from './files.ts';
import { jobEnded, type BatchJob } from './google.ts';
import { AmbiguousError, HttpError } from './http.ts';
import { list, num, str } from './json.ts';
import { failKey, fixedPrice, imagePrice, itemsOf, MUSIC_USD, sumPrices, takeId, UPSCALE_USD, usageCost, usd, type Entry, type Item, type Kind, type Price } from './ledger.ts';
import { mp3Seconds } from './mp3.ts';
import type { TrackDef } from './music.ts';
import { imageRequest, readBatchLine, readResponse, requestKey, type Picture, type RefPart } from './results.ts';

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
const planPrice = (ctx: Ctx, kind: 'batch' | 'online', plan: Planned[]): Price =>
  sumPrices(plan.map((p) => imagePrice(kind, promptOf(p.asset, p.item.n).length, ctx.picks.refsOf(p.asset.family).length)));

/** Affiche l'estimation. Sans `yes`, s'arrête là : aucune commande ne dépense sans accord explicite. */
function confirm(ctx: Ctx, what: string, price: Price, yes: boolean): boolean {
  const { ledger, out } = ctx;
  out(`${what} : environ ${usd(price.likely)}. Déjà engagé : ${usd(ledger.committed())} sur ${usd(ledger.cap)}.`);
  ledger.assertAffordable(price);
  if (!yes) out('Rien n’a été envoyé. Ajoutez --yes pour lancer.');
  return yes;
}

// ─── Lots d'images ────────────────────────────────────────────────────────────────────────────────
export async function submitImages(ctx: Ctx, assets: Asset[], o: { variants: number; label: string; yes: boolean; more?: boolean; online?: boolean }): Promise<void> {
  if (o.yes) await beforePaying(ctx);
  const plan = planImages(ctx, assets, o.variants, o.more), kind = o.online ? 'online' : 'batch';
  if (!plan.length) return ctx.out(`Rien à demander : ${plural(assets.length, 'sujet')} déjà servi${assets.length > 1 ? 's' : ''} (${plural(o.variants, 'prise')} chacun, en cours ou obtenue). --more pour en ajouter.`);
  const price = planPrice(ctx, kind, plan);
  if (!confirm(ctx, `${plural(plan.length, 'image')} pour ${plural(new Set(plan.map((p) => p.asset.key)).size, 'sujet')}, ${o.online ? 'en ligne (plein tarif)' : 'en lot (-50 %)'}`, price, o.yes)) return;
  if (o.online) return onlineImages(ctx, plan, o.label);

  const google = ctx.google();
  const rows = plan.map((p) => ({ item: p.item, request: imageRequest(p.asset, p.item.n, refsFor(ctx, p.asset)) }));
  const keys = rows.map((r) => requestKey(r.request));
  if (new Set(keys).size !== keys.length) throw new UserError('Deux requêtes du lot ont le même texte : leurs résultats seraient impossibles à distinguer. Rien n’a été envoyé.');
  const dir = `${CLOUD}/batch/${new Date().toISOString().slice(0, 10)}-${randomBytes(4).toString('hex')}`;
  // Les fichiers partent d'abord (gratuit), puis le budget est bloqué, puis le lot est créé.
  await google.upload(`${dir}/items.json`, JSON.stringify(rows.map((r, i) => ({ text: keys[i], ...r.item }))), 'application/json');
  await google.upload(`${dir}/input.jsonl`, `${rows.map((r) => JSON.stringify({ request: r.request })).join('\n')}\n`, 'application/jsonl');
  const entry = ctx.ledger.reserve({ kind: 'batch', label: o.label, items: plan.map((p) => p.item), price, dir });
  const job = await google.createBatch({ displayName: jobName(dir), input: `${dir}/input.jsonl`, outputPrefix: `${dir}/out/` }).catch((e: unknown) => {
    if (e instanceof AmbiguousError) return e;
    ctx.ledger.settle(entry, { status: 'void', note: messageOf(e).slice(0, 200) }); // refus net : aucun lot n'existe
    throw e;
  });
  if (!(job instanceof AmbiguousError)) attach(ctx, entry, job);
  else {
    ctx.out(`Réponse perdue (${messageOf(job)}). Vérification de l’envoi...`);
    await ctx.sleep(5000);
    await reconcile(ctx);
    if (entry.status !== 'sent') throw new UserError(`Impossible de savoir si le lot ${entry.id} est parti. Relancez « status » dans quelques minutes : il sera retrouvé ou annulé. N’envoyez rien d’autre avant.`);
  }
  ctx.out(`Lot ${entry.id} envoyé. Google le traite en général en moins de 24 h (jusqu’à 72 h d’attente en période chargée). Suite : « status », puis « fetch ».`);
  ctx.out('Enregistrez tools/assets/ledger.json dans git : c’est lui qui permet de retrouver ce lot depuis une autre machine.');
}
/** Nom du lot chez Google, tiré de son dossier : c'est lui qui permet de le retrouver. */
const jobName = (dir: string): string => dir.replaceAll('/', '-');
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
    const job = e.dir ? await ctx.google().findBatch(jobName(e.dir)) : null;
    if (job) { attach(ctx, e, job); ctx.out(`Lot ${e.id} retrouvé chez Google.`); }
    else if (Date.now() - Date.parse(e.at) > GRACE_MS) { ctx.ledger.settle(e, { status: 'void', note: 'jamais arrivé chez Google' }); ctx.out(`Lot ${e.id} jamais parti : réservation annulée.`); }
  }
}

/** Avant toute dépense : solde les envois coupés, puis vérifie que rien de ce que garde le seau ne manque au registre. */
async function beforePaying(ctx: Ctx): Promise<void> {
  await reconcile(ctx);
  const google = ctx.google(), { entries } = ctx.ledger, batches = `${CLOUD}/batch/`, takes = `${CLOUD}/takes/`;
  const dirs = new Set(entries.map((e) => e.dir)), paidTakes = new Set(entries.flatMap((e) => itemsOf(e).map((i) => `${i.key}/${takeId(e, i)}`)));
  const strange = (await google.listObjects(takes)).map((n) => n.slice(takes.length).replace(/\.\w+$/, '')).filter((t) => !paidTakes.has(t));
  for (const dir of new Set((await google.listObjects(batches)).map((n) => n.split('/').slice(0, 3).join('/')))) {
    // Un dossier seul ne prouve rien : les fichiers partent avant la réservation. C'est le lot qui coûte.
    if (!dirs.has(dir) && await google.findBatch(jobName(dir))) strange.push(`lot ${dir.slice(batches.length)}`);
  }
  if (strange.length) {
    throw new UserError(`Le registre ne connaît pas ${plural(strange.length, 'envoi')} déjà payé${strange.length > 1 ? 's' : ''} (${strange.slice(0, 5).join(', ')}${strange.length > 5 ? '...' : ''}) : le plafond serait faux. `
      + 'Reprenez la dernière version de tools/assets/ledger.json (git pull, ou l’autre machine), puis relancez. Rien n’a été envoyé.');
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
    const n = e.items.length, lost = Object.keys(e.failed ?? {}).length, loose = e.unmatched ?? 0, head = `${e.id}  ${e.label}, ${plural(n, 'élément')}`;
    if (e.status === 'void') ctx.out(`${head} : annulé, rien de facturé${e.note ? ` (${e.note})` : ''}`);
    else if (e.status === 'done') ctx.out(`${head} : ${n - lost - loose} obtenus${lost ? `, ${lost} perdus` : ''}${loose ? `, ${loose} à rattacher à la main` : ''}, ${usd(e.actualUsd ?? e.reservedUsd)}`);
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
      if (jobEnded(job.state)) await collect(ctx, e, job);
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
async function collect(ctx: Ctx, e: Entry, job: Pick<BatchJob, 'state' | 'ok' | 'error'>): Promise<void> {
  const google = ctx.google(), dir = e.dir ?? '', byText = new Map<string, Item>();
  for (const row of list(JSON.parse((await google.read(`${dir}/items.json`)).toString('utf8')))) {
    const text = str(row, 'text'), key = str(row, 'key'), n = num(row, 'n'), hash = str(row, 'hash');
    if (text && key && n !== undefined && hash !== undefined) byText.set(text, { key, n, hash });
  }
  const got = new Set<string>(), seen = new Set<string>(), failed: Record<string, string> = {}, each = e.reservedUsd / Math.max(1, e.items.length);
  const aside = join(ctx.paths.work, 'a-rattacher', e.id);
  let cost = 0, ran = 0, strays = 0;
  for (const file of (await google.listObjects(`${dir}/out/`)).filter((f) => f.endsWith('.jsonl'))) {
    for await (const line of google.lines(file)) {
      const mark = createHash('sha256').update(line).digest('hex');
      if (!line.trim() || seen.has(mark)) continue; // même ligne présente dans deux fichiers de sortie
      seen.add(mark);
      const row = readBatchLine(line), item = row && byText.get(row.key), id = item && failKey(item);
      if (id && got.has(id)) continue;
      // Toute ligne exécutée est facturée, qu'on sache ou non à quel sujet elle répond.
      if (!row?.free) { ran++; cost += usageCost('batch', row?.usage) ?? each; }
      if (row && item && id) {
        if (row.image) { await store(ctx, takePath(ctx, item.key, takeId(e, item), row.image.ext), row.image); got.add(id); delete failed[id]; } else failed[id] = row.error ?? 'réponse sans image';
        continue;
      }
      strays++;
      if (row?.image) { await store(ctx, join(aside, `${strays}.${row.image.ext}`), row.image); writeAtomic(join(aside, `${strays}.txt`), `${row.text}\n`); }
    }
  }
  const vanished = Math.max(0, job.ok - ran), silent = itemsOf(e).filter((i) => !got.has(failKey(i)) && !failed[failKey(i)]);
  cost += vanished * each;
  // Des images payées sans sujet connu : on ne sait pas lesquelles manquent. Rien n'est déclaré perdu, donc rien ne sera repayé, et la réservation n'est pas rendue.
  const unsure = strays + vanished > 0, loose = unsure ? silent : [];
  if (!unsure) for (const i of silent) failed[failKey(i)] = job.error ?? (job.state === DONE ? 'absent des résultats' : `lot ${STATES[job.state] ?? job.state}`);
  if (e.status === 'sent' || e.unmatched) ctx.ledger.settle(e, { status: 'done', actualUsd: unsure ? Math.max(cost, e.reservedUsd) : cost, failed, unmatched: loose.length });

  const lost = Object.keys(failed).length;
  ctx.out(`Lot ${e.id} : ${plural(got.size, 'image rangée', 'images rangées')}, ${lost} sans résultat, coût ${unsure ? 'compté par prudence' : 'réel'} ${usd(e.actualUsd ?? cost)}.`);
  for (const [k, why] of Object.entries(failed).slice(0, 10)) ctx.out(`  ${k.replace(' ', ' prise ')} : ${why}`);
  if (lost) ctx.out('  Relancez la même commande « submit » pour redemander ce qui manque.');
  if (strays) ctx.out(`  Attention : ${plural(strays, 'ligne')} du résultat impossible${strays > 1 ? 's' : ''} à rattacher. Ces images sont payées ; celles qui sont lisibles sont dans ${aside}, avec le texte reçu.`);
  if (vanished) ctx.out(`  Attention : Google annonce ${plural(vanished, 'image')} de plus que de lignes reçues. « fetch --again » relira le résultat.`);
  if (loose.length) {
    const wanted = loose.map((i) => `${i.key}/${takeId(e, i)}`);
    writeAtomic(join(aside, 'attendues.txt'), `${wanted.join('\n')}\n`);
    ctx.out(`  ${plural(loose.length, 'prise')} en attente, liste dans ${join(aside, 'attendues.txt')}. Pour en adopter une, déplacez l’image sous ce nom dans ${ctx.paths.raw}. « submit » ne les redemandera pas (sauf avec --more).`);
  }
}
/** Image d'une réponse : jointe, ou déposée par Google dans le seau. */
const bytesOf = async (ctx: Ctx, p: Picture): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array('data' in p ? p.data : await ctx.google().read(p.uri.replace(/^gs:\/\/[^/]+\//, '')));
async function store(ctx: Ctx, path: string, p: Picture): Promise<void> { if (!existsSync(path)) writeAtomic(path, await bytesOf(ctx, p)); }

/** Retélécharge ce qui a déjà été payé mais manque sur ce disque (nouvelle machine, dossier work effacé). */
async function restore(ctx: Ctx): Promise<void> {
  const absent = (e: Entry): Item[] => itemsOf(e).filter((i) => !e.failed?.[failKey(i)] && !localTakes(ctx, i.key).some((t) => t.take === takeId(e, i)));
  for (const e of ctx.ledger.entries.filter((x) => x.status === 'done' && absent(x).length)) {
    if (e.kind === 'batch') {
      // Des prises restaient à rattacher : le compte de Google dit s'il manque encore des lignes. Sans réponse de sa part, on suppose que tout a été fait.
      await collect(ctx, e, e.unmatched ? await ctx.google().getBatch(e.job ?? '').catch(() => ({ state: DONE, ok: e.items.length })) : { state: DONE, ok: 0 });
      continue;
    }
    for (const i of absent(e)) for (const name of await ctx.google().listObjects(`${CLOUD}/takes/${i.key}/${takeId(e, i)}.`)) {
      writeAtomic(join(ctx.paths.raw, i.key, name.split('/').at(-1) ?? ''), await ctx.google().read(name));
      ctx.out(`${i.key} ${takeId(e, i)} : retéléchargé.`);
    }
  }
}

// ─── Appels directs payants : image en ligne, agrandissement, musique ─────────────────────────────
/** Google a répondu, sans image : facturé selon les jetons annoncés, ou au prix prévu s'il ne dit rien. */
class Refused extends Error {
  readonly cost: number | undefined;
  constructor(message: string, cost: number | undefined) { super(message); this.cost = cost; }
}
/** Ce qu'un appel payé a rapporté, encore en mémoire. */
interface Goods { data: Uint8Array<ArrayBuffer>; ext: string; cost?: number; notes?: string }
interface Order { kind: Exclude<Kind, 'batch'>; label: string; item: Item; price: Price }

/**
 * Réserve, appelle, range, solde. Un résultat incertain est compté comme payé et n'est jamais rejoué en silence.
 * `call` est l'appel payant ; `read` en tire l'image ou le son. Dès que `call` a répondu, la dépense est acquise.
 */
async function paid<T>(ctx: Ctx, o: Order, call: () => Promise<T>, read: (answer: T) => Promise<Goods>): Promise<string> {
  const { ledger, out } = ctx, { item } = o, dir = join(ctx.paths.raw, item.key);
  // Un dossier où l'on ne peut pas écrire se découvre avant de payer.
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); } catch (err) { throw new UserError(`Impossible d’écrire dans ${dir} (${messageOf(err)}). Rien n’a été envoyé.`); }
  const e = ledger.reserve({ kind: o.kind, label: o.label, items: [item], price: o.price }), lost = (why: unknown): Record<string, string> => ({ [failKey(item)]: messageOf(why).slice(0, 200) });
  let answer: T;
  try { answer = await call(); } catch (err) {
    if (err instanceof AmbiguousError) ledger.settle(e, { status: 'done', actualUsd: e.reservedUsd, failed: lost(err), note: 'résultat incertain, compté par prudence' });
    else ledger.settle(e, { status: 'void', note: messageOf(err).slice(0, 200) });
    throw err;
  }
  let goods: Goods;
  try { goods = await read(answer); } catch (err) {
    ledger.settle(e, { status: 'done', actualUsd: (err instanceof Refused ? err.cost : undefined) ?? e.reservedUsd, failed: lost(err) });
    throw err instanceof Refused ? err : new AmbiguousError(`réponse payée mais illisible : ${messageOf(err)}`);
  }
  const path = takePath(ctx, item.key, takeId(e, item), goods.ext), cost = { status: 'done', actualUsd: goods.cost ?? o.price.likely } as const;
  let unwritten: unknown;
  try {
    writeAtomic(path, goods.data);
    if (goods.notes) writeAtomic(path.replace(/\w+$/, 'txt'), `${goods.notes}\n`);
    ledger.settle(e, cost);
  } catch (err) { unwritten = err; }
  // Copie de secours dans le seau, depuis la mémoire : le dossier work n'est pas versionné, et le disque vient peut-être de lâcher.
  const copied = await ctx.google().upload(`${CLOUD}/takes/${item.key}/${takeId(e, item)}.${goods.ext}`, goods.data, MIME[goods.ext] ?? 'application/octet-stream')
    .then(() => true, (err: unknown) => { out(`  Copie de secours impossible : ${messageOf(err)}`); return false; });
  if (unwritten === undefined) return path;
  const stop = `Arrêt : ${item.key} est payé mais n’a pas pu être écrit ici (${messageOf(unwritten)}). ${copied ? 'Une copie est dans le seau : réparez le disque, puis « fetch --again ».' : 'La copie dans le seau a échoué aussi : cette prise est perdue.'}`;
  try { ledger.settle(e, { ...cost, ...(!copied && { failed: lost(unwritten) }) }); } catch { /* le registre garde la réservation : elle sera comptée à la prochaine commande */ }
  throw new UserError(stop);
}
/** Sujet refusé par les filtres de Google (droits d'auteur, sécurité) : non facturé, et propre à ce sujet. */
const isBlocked = (e: unknown): boolean => e instanceof HttpError && e.status === 400 && /blocked|recitation|prohibited|safety/i.test(e.message);
/** Appels payants l'un après l'autre. Un refus isolé n'arrête rien ; on s'arrête quand insister ne ferait que payer. */
async function inTurn<T>(ctx: Ctx, all: T[], name: (t: T) => string, run: (t: T) => Promise<void>): Promise<number> {
  let ok = 0, unsure = 0;
  for (const t of all) {
    try { await run(t); ok++; unsure = 0; } catch (e) {
      if (e instanceof UserError) throw e;
      ctx.out(`${name(t)} : ${messageOf(e)}`);
      if (e instanceof Refused || isBlocked(e)) { unsure = 0; continue; }
      if (!(e instanceof AmbiguousError)) throw new UserError('Arrêt : l’appel n’a pas abouti (raison ci-dessus). Il n’est pas facturé. Lancez « check ».');
      if (++unsure === 2) throw new UserError('Arrêt : deux appels de suite sans résultat, comptés comme payés. Voyez les raisons ci-dessus avant de relancer.');
    }
  }
  return ok;
}
const readBytes = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(path));

const oneImage = (ctx: Ctx, o: Order, request: object): Promise<string> => paid(ctx, o, () => ctx.google().generate(request), async (answer) => {
  const r = readResponse(answer), cost = usageCost('online', r.usage);
  if (!r.image) throw new Refused(r.error ?? 'réponse sans image', cost);
  return { data: await bytesOf(ctx, r.image), ext: r.image.ext, ...(cost !== undefined && { cost }) };
});
async function onlineImages(ctx: Ctx, plan: Planned[], label: string): Promise<void> {
  const name = ({ item }: Planned): string => `${item.key} prise ${item.n}`;
  const ok = await inTurn(ctx, plan, name, async (p) => {
    await oneImage(ctx, { kind: 'online', label, item: p.item, price: planPrice(ctx, 'online', [p]) }, imageRequest(p.asset, p.item.n, refsFor(ctx, p.asset)));
    ctx.out(`${name(p)} : reçue.`);
  });
  ctx.out(`${ok} sur ${plan.length} reçues. Suite : « sheet ».`);
}

export async function upscaleBackgrounds(ctx: Ctx, o: { only?: string; yes: boolean }, match: (key: string) => boolean): Promise<void> {
  if (o.yes) await beforePaying(ctx);
  const todo = [...ctx.picks.picks].filter(([key, p]) => /^(bg|terrain)\//.test(key) && match(key) && !p.take.startsWith('u')).flatMap(([key, pick]) => {
    const src = localTakes(ctx, key).find((t) => t.take === pick.take);
    if (!src) ctx.out(`${key} : la prise ${pick.take} manque ici, lancez « fetch --again ».`);
    // L'empreinte d'un agrandissement est sa source : la même image n'est jamais agrandie deux fois.
    return src ? [{ key, pick, src, done: ctx.ledger.takes(key, `up:${pick.take}`)[0], item: ctx.ledger.missing(key, `up:${pick.take}`, 1)[0] }] : [];
  });
  const choose = (key: string, take: string, flip: boolean): void => { ctx.picks.picks.set(key, { take, ...(flip && { flip: true as const }) }); ctx.picks.save(); };
  for (const t of todo) if (t.done?.entry.status === 'done') { choose(t.key, takeId(t.done.entry, t.done.item), !!t.pick.flip); ctx.out(`${t.key} : déjà agrandi.`); }
  const left = todo.flatMap(({ item, ...t }) => (item ? [{ ...t, item }] : [])), price = fixedPrice(UPSCALE_USD);
  if (!left.length) return ctx.out('Aucun décor à agrandir (choisissez d’abord les décors avec « pick »).');
  if (!confirm(ctx, `Agrandissement 2K de ${plural(left.length, 'décor')}, en ligne`, sumPrices(left.map(() => price)), o.yes)) return;
  await inTurn(ctx, left, (t) => t.key, async ({ key, pick, src, item }) => {
    const path = await oneImage(ctx, { kind: 'upscale', label: 'agrandissement 2K', item, price }, {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: MIME[src.ext], data: Buffer.from(readBytes(src.path)).toString('base64') } }] }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { task: 'UPSCALE', imageSize: '2K', imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: 95 } } },
    });
    choose(key, path.split('/').at(-1)?.replace(/\.\w+$/, '') ?? pick.take, !!pick.flip);
    ctx.out(`${key} : agrandi et choisi.`);
  });
}

export async function composeMusic(ctx: Ctx, tracks: TrackDef[], o: { variants: number; yes: boolean; more?: boolean }): Promise<void> {
  if (o.yes) await beforePaying(ctx);
  const plan = tracks.flatMap((track) => {
    const key = `music/${track.id}`, hash = trackHash(track), have = o.more ? ctx.ledger.takes(key, hash).length : 0;
    return ctx.ledger.missing(key, hash, have + o.variants).map((item) => ({ track, item }));
  });
  if (!plan.length) return ctx.out('Rien à composer : tous ces morceaux existent déjà. --more pour une autre version.');
  const price = fixedPrice(MUSIC_USD);
  if (!confirm(ctx, `${plural(plan.length, 'morceau', 'morceaux')} avec Lyria 3 Pro, en ligne (pas de lot possible)`, sumPrices(plan.map(() => price)), o.yes)) return;
  await inTurn(ctx, plan, (t) => t.item.key, async ({ track, item }) => {
    const path = await paid(ctx, { kind: 'music', label: `musique ${track.id}`, item, price }, () => ctx.google().compose(track.prompt),
      ({ audio, notes }) => Promise.resolve({ data: new Uint8Array(audio), ext: 'mp3', notes }));
    const seconds = mp3Seconds(readBytes(path));
    ctx.out(`${item.key} : reçu, ${seconds ? `${Math.round(seconds)} s` : 'durée illisible, à écouter'}.`);
  });
}
