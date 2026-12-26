/** Commandes locales : inventaire, consignes, choix, références, contrôle de l'accès. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { promptOf, select, trackHash, type Asset } from './catalog.ts';
import type { Ctx } from './context.ts';
import { messageOf, UserError } from './errors.ts';
import { writeAtomic } from './files.ts';
import { HttpError } from './http.ts';
import { inspect } from './images.ts';
import { hashFor, localTakes } from './jobs.ts';
import { imagePrice, MUSIC_USD, usd } from './ledger.ts';
import { loopFits, mp3Seconds } from './mp3.ts';
import { parsePick } from './picks.ts';
import { FAMILIES, SPECS, type Family } from './style.ts';

export function listAssets(ctx: Ctx, only: string | undefined): void {
  const { out } = ctx, takes = (a: Asset): number => ctx.ledger.takes(a.key, hashFor(ctx, a)).length;
  if (only) {
    for (const a of select(ctx.assets, (x) => x.key, only)) out(`${a.key.padEnd(38)} ${takes(a)} prise(s)  choix : ${ctx.picks.picks.get(a.key)?.take ?? '-'}  ${a.label}`);
    return;
  }
  out('Famille             sujets  au moins 1 prise  choisis  coût restant pour 1 prise chacun (lot)');
  let total = 0;
  for (const f of FAMILIES) {
    const own = ctx.assets.filter((a) => a.family === f), left = own.filter((a) => !takes(a));
    const cost = left.reduce((s, a) => s + imagePrice('batch', promptOf(a, 1).length, ctx.picks.refsOf(f).length).likely, 0);
    total += cost;
    out(`${SPECS[f].label.padEnd(20)}${String(own.length).padStart(5)}${String(own.length - left.length).padStart(17)}${String(own.filter((a) => ctx.picks.picks.has(a.key)).length).padStart(10)}  ${usd(cost)}`);
  }
  const missing = ctx.tracks.filter((t) => !ctx.ledger.takes(`music/${t.id}`, trackHash(t)).length).length;
  out(`${'Musiques'.padEnd(20)}${String(ctx.tracks.length).padStart(5)}${String(ctx.tracks.length - missing).padStart(17)}${String(ctx.tracks.filter((t) => ctx.picks.picks.has(`music/${t.id}`)).length).padStart(10)}  ${usd(missing * MUSIC_USD)} (en ligne)`);
  out(`Total : ${ctx.assets.length} images et ${ctx.tracks.length} morceaux, environ ${usd(total + missing * MUSIC_USD)} pour compléter à 1 prise. Engagé : ${usd(ctx.ledger.committed())} sur ${usd(ctx.ledger.cap)}.`);
}

/** Écrit toutes les consignes dans un fichier lisible, pour les relire avant de payer. */
export function exportPrompts(ctx: Ctx, only: string | undefined): string {
  const all = [...ctx.assets.map((a) => ({ key: a.key, label: a.label, spec: `${SPECS[a.family].aspect}${SPECS[a.family].cutout ? ', détouré' : ''}`, text: promptOf(a, 1) })),
    ...ctx.tracks.map((t) => ({ key: `music/${t.id}`, label: t.label, spec: `${t.seconds} s${t.loop ? ', bouclé' : ''}`, text: t.prompt }))];
  const chosen = select(all, (p) => p.key, only), path = join(ctx.paths.work, 'consignes.md');
  writeAtomic(path, chosen.map((p) => `## ${p.key} (${p.label}, ${p.spec})\n\n${p.text}\n`).join('\n'));
  ctx.out(`${chosen.length} consignes écrites dans ${path}`);
  return path;
}

export async function pick(ctx: Ctx, args: string[], o: { from?: string; auto?: boolean; only?: string }): Promise<void> {
  const known = new Set([...ctx.assets.map((a) => a.key), ...ctx.tracks.map((t) => `music/${t.id}`)]);
  if (o.auto) {
    // Dernière prise sans défaut bloquant, pour tout ce qui n'a pas encore de choix.
    let n = 0;
    for (const key of select([...known], (k) => k, o.only)) {
      if (ctx.picks.picks.has(key)) continue;
      const asset = ctx.assets.find((a) => a.key === key);
      for (const t of localTakes(ctx, key).reverse()) {
        const check = asset && (await inspect(t.path, SPECS[asset.family]));
        if (check?.issues.length) continue;
        ctx.picks.picks.set(key, { take: t.take });
        n++;
        break;
      }
    }
    ctx.picks.save();
    return ctx.out(`${n} choix faits d’office (dernière prise sans défaut repéré). Vérifiez-les sur la planche.`);
  }
  const from = o.from && ctx.file(o.from);
  if (o.from && !from) throw new UserError(`Fichier introuvable : ${o.from}.`);
  const words = [...args, ...(from ? readFileSync(from, 'utf8').split(/\s+/) : [])].filter(Boolean);
  if (!words.length) throw new UserError('Indiquez au moins un choix, par exemple : pick enemy/moustique=b001-2 (ou --auto, ou --from choix.txt).');
  // Tout est vérifié avant d'enregistrer quoi que ce soit.
  const parsed = words.map(parsePick);
  for (const { key, pick: p } of parsed) {
    if (!known.has(key)) throw new UserError(`Élément inconnu : ${key}.`);
    if (!p) continue;
    const takes = localTakes(ctx, key), take = takes.find((t) => t.take === p.take);
    if (!take) throw new UserError(`${key} n’a pas de prise ${p.take} ici. Prises présentes : ${takes.map((t) => t.take).join(', ') || 'aucune'}.`);
    if (!p.loop) continue;
    if (take.ext !== 'mp3') throw new UserError(`${key} n’est pas un morceau : :loop ne s’y applique pas.`);
    const seconds = mp3Seconds(readFileSync(take.path));
    if (!loopFits(p.loop, seconds)) throw new UserError(`${key} : la boucle ${p.loop.join('-')} sort du morceau, qui dure ${seconds.toFixed(1)} s.`);
  }
  for (const { key, pick: p } of parsed) if (p) ctx.picks.picks.set(key, p); else ctx.picks.picks.delete(key);
  ctx.picks.save();
  ctx.out(`${parsed.length} choix enregistrés. Suite : « publish ».`);
}

/** Donne une image de référence à une famille : le modèle en reprend la lumière, les matières et les couleurs. */
export async function setReference(ctx: Ctx, args: string[]): Promise<void> {
  const [family, ...sources] = args;
  if (!FAMILIES.includes(family as Family) || !sources.length) throw new UserError(`Écriture attendue : ref <famille> <clé ou fichier image> [...], ou ref <famille> none. Familles : ${FAMILIES.join(', ')}.`);
  if (sources[0] === 'none') { ctx.picks.refs.delete(family ?? ''); ctx.picks.save(); return ctx.out(`Plus de référence pour ${family}.`); }
  if (sources.length > 3) throw new UserError('Trois références au maximum : au-delà, le modèle les mélange.');
  const refs = [];
  for (const src of sources) {
    const file = ctx.file(src), path = file ?? localTakes(ctx, src).find((t) => t.take === ctx.picks.picks.get(src)?.take)?.path;
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[extname(path ?? '').toLowerCase()];
    if (!path || !mime) throw new UserError(`${src} n’est ni un sujet déjà choisi avec « pick », ni un fichier png, jpg ou webp.`);
    const data = new Uint8Array(readFileSync(path)), object = `angle-mort/refs/${createHash('sha256').update(data).digest('hex').slice(0, 16)}${extname(path).toLowerCase()}`;
    await ctx.google().upload(object, data, mime);
    refs.push({ object, mime, from: file ? 'fichier' : src });
  }
  ctx.picks.refs.set(family ?? '', refs);
  ctx.picks.save();
  ctx.out(`${refs.length} référence(s) pour ${family}. Les prises déjà faites sans elle ne comptent plus : « submit --only ${family} » en redemandera.`);
}

const NEEDED = ['storage.objects.create', 'storage.objects.get', 'storage.objects.list'];
/** Contrôle complet et gratuit de l'accès à Google, avec le remède de chaque panne. Renvoie vrai si tout va. */
export async function check(ctx: Ctx): Promise<boolean> {
  const { out } = ctx, g = ctx.google();
  let ok = true;
  out(`Clé lisible : projet ${g.project}, seau gs://${g.bucket}`);
  const step = async (what: string, run: () => Promise<string>, remedy: (e: unknown) => string): Promise<boolean> => {
    try { out(`OK     ${what}${await run()}`); return true; } catch (e) {
      ok = false;
      out(`ÉCHEC  ${what} : ${messageOf(e)}`);
      out(`       ${remedy(e)}`);
      return false;
    }
  };
  const code = (e: unknown): number => (e instanceof HttpError ? e.status : 0);
  const network = 'Vérifiez l’accès réseau à oauth2.googleapis.com, storage.googleapis.com et aiplatform.googleapis.com.';
  if (!(await step('authentification', async () => { await g.authenticate(); return ''; }, (e) => (code(e) ? 'La clé a été supprimée, désactivée ou tronquée : régénérez-la (docs/IMAGES.md § 1).' : network)))) return false;
  await step('seau de stockage', async () => {
    const have = await g.bucketPermissions(NEEDED), lack = NEEDED.filter((p) => !have.includes(p));
    if (lack.length) throw new Error(`il manque ${lack.join(', ')}`);
    return ' (lecture et écriture)';
  }, (e) => (code(e) === 404
    ? `Créez-le : gcloud storage buckets create gs://${g.bucket} --project=${g.project} --location=EU --uniform-bucket-level-access --soft-delete-duration=0`
    : `Donnez le rôle roles/storage.objectAdmin au compte de service sur gs://${g.bucket} (docs/IMAGES.md § 1).`));
  const vertex = (e: unknown): string => (code(e) === 403
    ? `Activez l’API (gcloud services enable aiplatform.googleapis.com --project=${g.project}) et donnez le rôle roles/aiplatform.user au compte de service. Comptez quelques minutes.`
    : code(e) === 404 ? 'Le modèle n’est pas ouvert à ce projet : vérifiez-le dans Model Garden, et que la facturation est active.' : network);
  await step('modèle d’image', async () => { await g.countTokens('test'); return ' (comptage de jetons, gratuit)'; }, vertex);
  await step('lots Vertex AI', async () => { await g.canListBatches(); return ''; }, vertex);
  out('Info   Lyria n’a pas de test gratuit : la première commande « music » dira si l’accès est ouvert.');
  out(`Budget : ${usd(ctx.ledger.committed())} engagés sur ${usd(ctx.ledger.cap)}.`);
  out(ok ? 'Tout est prêt. Suite : « sample ».' : 'Corrigez les points ci-dessus puis relancez « check ».');
  return ok;
}
