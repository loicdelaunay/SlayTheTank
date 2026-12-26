/** Planche-contact : page HTML autonome pour choisir, et images PNG à regarder ou à envoyer. */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import sharp, { type OverlayOptions } from 'sharp';
import type { Asset } from './catalog.ts';
import type { Ctx } from './context.ts';
import { writeAtomic } from './files.ts';
import { inspect, thumb } from './images.ts';
import { localTakes } from './jobs.ts';
import { FAMILIES, SPECS } from './style.ts';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
interface Cell { asset: Asset; take: string; path: string; issues: string[]; picked: boolean; flip: boolean }

export async function sheet(ctx: Ctx, match: (key: string) => boolean, o: { png: boolean }): Promise<string[]> {
  const cells: Cell[] = [];
  for (const asset of ctx.assets.filter((a) => match(a.key))) {
    const pick = ctx.picks.picks.get(asset.key);
    for (const t of localTakes(ctx, asset.key)) {
      cells.push({ asset, take: t.take, path: t.path, picked: pick?.take === t.take, flip: pick?.take === t.take && !!pick.flip, issues: t.take.startsWith('u') ? [] : (await inspect(t.path, SPECS[asset.family])).issues });
    }
  }
  const tracks = ctx.tracks.filter((t) => match(`music/${t.id}`)).map((t) => ({ t, takes: localTakes(ctx, `music/${t.id}`), pick: ctx.picks.picks.get(`music/${t.id}`)?.take })).filter((x) => x.takes.length);
  if (!cells.length && !tracks.length) { ctx.out('Aucune prise à montrer. Lancez « fetch » (ou « fetch --again » sur une nouvelle machine).'); return []; }

  const groups = new Map<string, string[]>();
  for (const c of cells) {
    const html = `<label class="take${c.picked ? ' on' : ''}" title="${esc(c.asset.subject)}"><input type="radio" name="${esc(c.asset.key)}" value="${c.take}"${c.picked ? ' checked data-saved="1"' : ''}>`
      + `<img alt="" loading="lazy" src="data:image/webp;base64,${(await thumb(c.path, 340)).toString('base64')}"${c.flip ? ' class="flip"' : ''}><span>${c.take}${c.issues.length ? ` <b>${esc(c.issues.join(', '))}</b>` : ''}</span></label>`;
    const g = groups.get(c.asset.key);
    if (g) g.push(html); else groups.set(c.asset.key, [html]);
  }
  const byKey = new Map(ctx.assets.map((a) => [a.key, a]));
  const families = FAMILIES.map((f) => ({ f, items: [...groups].filter(([key]) => byKey.get(key)?.family === f) })).filter((x) => x.items.length);
  const images = families.map(({ f, items }) => `<h2>${SPECS[f].label}</h2><div class="grid f-${f}">${items.map(([key, takes]) =>
    `<section data-key="${esc(key)}"><h3>${esc(byKey.get(key)?.label ?? key)} <small>${esc(key)}</small>${SPECS[f].cutout ? '<button type="button" class="mirror">Miroir</button>' : ''}</h3><div class="takes">${takes.join('')}</div></section>`).join('')}</div>`).join('');
  const music = tracks.length ? `<h2>Musiques</h2><p class="hint">L’écoute marche en ouvrant cette page depuis le dossier work.</p><div class="grid">${tracks.map(({ t, takes, pick }) =>
    `<section data-key="music/${t.id}"><h3>${esc(t.label)} <small>music/${t.id}</small></h3>${takes.map((k) => `<label class="track"><input type="radio" name="music/${t.id}" value="${k.take}"${k.take === pick ? ' checked data-saved="1"' : ''}> ${k.take} <audio controls preload="none" src="${esc(relative(ctx.paths.work, k.path))}"></audio></label>`).join('')}</section>`).join('')}</div>` : '';
  const path = join(ctx.paths.work, 'planche.html');
  writeAtomic(path, PAGE(images + music));
  const files = [path];
  if (o.png && cells.length) files.push(...(await pngPages(ctx, cells)));
  ctx.out(`${cells.length + tracks.reduce((s, t) => s + t.takes.length, 0)} prises sur la planche :`);
  files.forEach((f) => ctx.out(`  ${f}`));
  return files;
}

const COLS = 4, CELL = 300, PIC = 225, ROW = PIC + 46, ROWS = 6;
async function pngPages(ctx: Ctx, cells: Cell[]): Promise<string[]> {
  const files: string[] = [];
  mkdirSync(ctx.paths.work, { recursive: true });
  for (const f of readdirSync(ctx.paths.work)) if (/^planche-\d+\.png$/.test(f)) rmSync(join(ctx.paths.work, f));
  for (let p = 0; p * COLS * ROWS < cells.length; p++) {
    const page = cells.slice(p * COLS * ROWS, (p + 1) * COLS * ROWS), height = Math.ceil(page.length / COLS) * ROW + 8, layers: OverlayOptions[] = [];
    let labels = '';
    for (const [i, c] of page.entries()) {
      const x = (i % COLS) * CELL + 8, y = Math.floor(i / COLS) * ROW + 8;
      const pic = await sharp(c.path).resize({ width: CELL - 8, height: PIC, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      layers.push({ input: c.flip ? await sharp(pic).flop().toBuffer() : pic, left: x, top: y });
      labels += `<text x="${x + 2}" y="${y + PIC + 15}" font-size="14" font-weight="bold" fill="#f6f5f0">${esc(c.asset.label.slice(0, 34))}</text>`
        + `<text x="${x + 2}" y="${y + PIC + 31}" font-size="12" fill="${c.issues.length ? '#ff9d86' : '#cfe3d9'}">${esc(`${c.take} ${c.asset.key}${c.issues.length ? `, ${c.issues.join(', ')}` : ''}`.slice(0, 48))}</text>`
        + (c.picked ? `<rect x="${x}" y="${y}" width="${CELL - 8}" height="${PIC}" fill="none" stroke="#ffc53d" stroke-width="4"/>` : '');
    }
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${COLS * CELL + 8}" height="${height}" font-family="Archivo, 'DejaVu Sans', Arial, sans-serif">${labels}</svg>`), left: 0, top: 0 });
    const file = join(ctx.paths.work, `planche-${p + 1}.png`);
    writeAtomic(file, await sharp({ create: { width: COLS * CELL + 8, height, channels: 3, background: '#1f4a3d' } }).composite(layers).png().toBuffer());
    files.push(file);
  }
  return files;
}

const PAGE = (body: string): string => `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Angle Mort, planche-contact</title>
<style>
body{margin:0;padding:16px 16px 96px;background:#1f4a3d;color:#f6f5f0;font:15px/1.4 system-ui,sans-serif}h1{margin:0;font-size:22px}h2{margin:28px 0 10px;font-size:19px}
h3{margin:0 0 6px;font-size:15px}small{font-weight:400;opacity:.75}.hint{opacity:.85;margin:4px 0}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px}
section{background:#173a30;padding:10px;border-radius:6px}.takes{display:flex;flex-wrap:wrap;gap:8px}.take{cursor:pointer;flex:1 1 150px;max-width:340px}
.take input{position:absolute;opacity:0}.take img{display:block;width:100%;border-radius:4px;outline:3px solid transparent;background:repeating-conic-gradient(#5b6b64 0 25%,#6d7d76 0 50%) 0/20px 20px}
.take:has(:checked) img{outline-color:#ffc53d}.take:has(:focus-visible) img{outline-color:#fff}.take img.flip{transform:scaleX(-1)}.take b{color:#ff9d86}.track{display:flex;align-items:center;gap:8px;margin:4px 0}.track audio{flex:1;height:34px;min-width:0}
button{font:inherit;padding:8px 14px;border:0;border-radius:4px;background:#f6f5f0;color:#1c1b1a;cursor:pointer}.mirror{float:right;padding:2px 8px;font-size:13px}
#bar{position:fixed;inset:auto 0 0;background:#1c1b1a;padding:10px 16px;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
</style></head><body><h1>Planche-contact</h1><p class="hint">Cliquez sur la meilleure prise de chaque sujet, puis copiez les choix et collez-les à la suite de la commande « pick » (ou envoyez-les tels quels).</p>
${body}
<div id="bar"><button type="button" id="copy">Copier les nouveaux choix</button><button type="button" id="save">Télécharger choix.txt</button><span id="n"></span></div>
<script>
const flips=new Set([...document.querySelectorAll('section')].filter(s=>s.querySelector('img.flip')).map(s=>s.dataset.key)),start=new Set(flips);
const choices=()=>[...document.querySelectorAll('input:checked')].filter(i=>!i.dataset.saved||flips.has(i.name)!==start.has(i.name)).map(i=>i.name+'='+i.value+(flips.has(i.name)?':flip':''));
const n=()=>{document.getElementById('n').textContent='Nouveaux choix : '+choices().length};
document.addEventListener('change',n);n();
document.querySelectorAll('.mirror').forEach(b=>b.addEventListener('click',()=>{const s=b.closest('section'),k=s.dataset.key,on=!flips.has(k);on?flips.add(k):flips.delete(k);s.querySelectorAll('img').forEach(i=>i.classList.toggle('flip',on));n()}));
document.getElementById('copy').addEventListener('click',async e=>{const t=choices().join(' ');try{await navigator.clipboard.writeText(t);e.target.textContent='Copié'}catch{prompt('Copiez ce texte :',t)}});
document.getElementById('save').addEventListener('click',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([choices().join('\\n')+'\\n'],{type:'text/plain'}));a.download='choix.txt';a.click()});
</script></body></html>
`;
