import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { imageAssets, matcher, musicAssets, sampleOf, select, selectTracks } from './catalog.ts';
import { check, exportPrompts, listAssets, pick, setReference } from './commands.ts';
import { createCtx, pathsIn } from './context.ts';
import { messageOf, UserError } from './errors.ts';
import { cancel, composeMusic, fetchResults, status, submitImages, upscaleBackgrounds } from './jobs.ts';
import { withLock } from './lock.ts';
import { publish } from './publish.ts';
import { sheet } from './sheet.ts';

const HELP = `Images et musiques d'Angle Mort (Vertex AI). Mode d'emploi : docs/IMAGES.md

  npm run assets -w @angle-mort/assets -- <commande> [options]

  check                 vérifie la clé, le seau et l'accès au modèle (gratuit)
  list                  inventaire, avancement et coût restant
  prompts               écrit les consignes dans work/consignes.md
  sample                planche test : 12 sujets variés
  submit                demande les images en lot (-50 %)
  status                état des lots et du budget
  fetch                 récupère les lots terminés
  sheet                 planche-contact (HTML, et PNG avec --png)
  pick <clé>=<prise>    choisit une prise (:flip = miroir, :loop=a-b = boucle)
  ref <famille> <clé>   image de référence pour le style d'une famille
  publish               écrit les fichiers du jeu et manifest.json
  music                 compose les musiques avec Lyria (en ligne)
  upscale-bg            passe les décors choisis en 2K (en ligne)
  cancel <lot>          annule un lot en cours

  --only <motif>        card, enemy/*, card/casemate-*, music : map-*, boss-2
  --variants <n>        nombre de prises visé par sujet (submit : 2, sample et music : 1)
  --more                ajoute ces prises à celles qui existent
  --online              tout de suite, au plein tarif (sample et submit)
  --yes                 confirme la dépense ; sans lui, seul le devis s'affiche
  --wait                attend la fin des lots (fetch)
  --again               retélécharge ce qui manque sur ce disque (fetch)
  --auto, --from <f>    choix d'office, ou lus dans un fichier (pick)`;

async function main(argv: string[]): Promise<number> {
  const { positionals: [command, ...rest], values: v } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      only: { type: 'string' }, variants: { type: 'string' }, more: { type: 'boolean' }, online: { type: 'boolean' }, yes: { type: 'boolean' }, wait: { type: 'boolean' },
      again: { type: 'boolean' }, auto: { type: 'boolean' }, from: { type: 'string' }, png: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (!command || v.help) { console.log(HELP); return command || v.help ? 0 : 1; }
  const count = (fallback: number): number => {
    const n = v.variants === undefined ? fallback : Number(v.variants);
    if (!Number.isInteger(n) || n < 1 || n > 10) throw new UserError('--variants attend un nombre entier de 1 à 10.');
    return n;
  };
  const tool = resolve(import.meta.dirname, '..');
  const paths = pathsIn(tool, resolve(tool, '../../apps/web/public/assets'));
  const run = async (): Promise<boolean | void> => {
    const ctx = createCtx({ paths, assets: imageAssets(), tracks: musicAssets(), env: process.env, out: (s) => console.log(s) });
    const yes = !!v.yes, images = (): typeof ctx.assets => select(ctx.assets, (a) => a.key, v.only);
    switch (command) {
      case 'check': return check(ctx);
      case 'list': return listAssets(ctx, v.only);
      case 'prompts': exportPrompts(ctx, v.only); return;
      case 'sample': return submitImages(ctx, sampleOf(ctx.assets), { variants: count(1), label: 'planche test', yes, more: v.more, online: v.online });
      case 'submit': return submitImages(ctx, images(), { variants: count(2), label: v.only ?? 'toutes les images', yes, more: v.more, online: v.online });
      case 'status': return status(ctx);
      case 'fetch': return fetchResults(ctx, { wait: v.wait, again: v.again });
      case 'cancel': return cancel(ctx, rest[0] ?? '');
      case 'sheet': await sheet(ctx, matcher(v.only), { png: !!v.png }); return;
      case 'pick': return pick(ctx, rest, { from: v.from, auto: v.auto, only: v.only });
      case 'ref': return setReference(ctx, rest);
      case 'publish': await publish(ctx); return;
      case 'music': return composeMusic(ctx, selectTracks(ctx.tracks, v.only), { variants: count(1), yes, more: v.more });
      case 'upscale-bg': return upscaleBackgrounds(ctx, { yes }, matcher(v.only));
      default: throw new UserError(`Commande inconnue : ${command}.\n\n${HELP}`);
    }
  };
  return (await withLock(paths.work, run)) === false ? 1 : 0;
}

// fetch de Node n'utilise le proxy de l'environnement que si cette variable est posée AVANT le démarrage : on se relance.
if ((process.env.HTTPS_PROXY ?? process.env.https_proxy) && process.env.NODE_USE_ENV_PROXY === undefined) {
  const r = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' } });
  process.exit(r.status ?? 1);
}
// Sortie coupée (« | head ») : on finit le travail en silence plutôt que de tomber au milieu d'un envoi payant.
process.stdout.on('error', () => undefined);
try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  const badOption = e instanceof Error && 'code' in e && String(e.code).startsWith('ERR_PARSE_ARGS');
  console.error(e instanceof UserError ? e.message : badOption ? `${messageOf(e)}\n\n${HELP}` : `Erreur : ${messageOf(e)}`);
  process.exitCode = 1;
}
