/**
 * Banc d'essai des styles de deck : npm run sim:styles -- --tank billard --runs 10
 * Pour chaque style (content/styles.ts), monte un paquet type de fin de partie (départ allégé, cartes du style, deux canons) et le
 * lance contre des rencontres de l'acte III. Montre les PV perdus, la durée, et les dégâts faits à chaque tour : un bon combo grimpe.
 */
import type { TankId } from '../src/types.ts';
import { STYLES } from '../src/content/styles.ts';
import { cardDef } from '../src/registry.ts';
import { readArgs } from './args.ts';
import { fight } from './lab.ts';

const { args, number } = readArgs(process.argv.slice(2), ['tank', 'runs', 'enemy', 'style', 'log', 'seed']);
const tank = (args.get('tank') ?? 'casemate') as TankId, runs = number('runs', 8, 1, 1000);
const foes = (args.get('enemy') ?? 'a3w-vitre-et-laiton,a3n-galerie-des-glaces,a3e-piece-unique,a3b-chef-d-oeuvre,a3b-collectionneur').split(',');
const GUNS: Record<string, string[]> = { mines: ['gun-lance-mines'], mitraille: ['gun-canon-rotatif'], carambolage: ['gun-canon-courbe'], tourelles: ['gun-rampe-de-tourelles'], brasier: ['gun-canon-a-braises'], forteresse: ['gun-canon-eperon'] };
for (const style of STYLES[tank].filter((s) => !args.has('style') || s.id === args.get('style'))) {
  const own = style.cards.filter((id) => cardDef(id).rarity !== 'starter');
  const deck = [
    ...Array<string>(2).fill(`${tank}-tir`), ...Array<string>(5).fill(`${tank}-renfort`), `${tank}-special-1`, `${tank}-special-2`,
    ...own, ...own.filter((id) => cardDef(id).rarity === 'common' && cardDef(id).type !== 'system').slice(0, Math.max(0, 12 - own.length)),
  ].map((id, i) => ({ id, up: (i >= 2 && i < 7) || (i >= 9 && i % 2 === 0) }));
  const relics = [...(GUNS[style.id] ?? ['gun-culasse-automatique']), 'gun-canon-long', 'relic-coque-doublee', 'relic-tampon-amortisseur', 'relic-bille-d-acier', 'relic-pot-entame'];
  const cells = foes.map((encounter) => {
    let won = 0, lost = 0, turns = 0;
    const byTurn: number[] = [], alive: number[] = [];
    for (let i = 0; i < runs; i++) {
      const r = fight({ tanks: [tank], encounter, seed: `${args.get('seed') ?? 's'}-${i}`, bot: 'tacticien', deck, relics, tactics: { particles: 2, beam: 3 }, ...(args.has('log') && i === 0 ? { log: (l: string) => console.log(l) } : {}) });
      won += r.won ? 1 : 0; lost += r.lost; turns += r.turns;
      r.dealt.forEach((n, t) => { byTurn[t] = (byTurn[t] ?? 0) + n; alive[t] = (alive[t] ?? 0) + 1; });
    }
    return { encounter, won, lost: lost / runs, turns: turns / runs, dealt: byTurn.map((n, t) => Math.round(n / alive[t]!)) };
  });
  const all = cells.reduce((n, c) => n + c.won, 0) / (cells.length * runs);
  console.log(`${tank}/${style.id}`.padEnd(26), `gagné ${Math.round(all * 100)} %`, `${deck.length} cartes`);
  for (const c of cells) console.log('  ', c.encounter.padEnd(24), `${c.won}/${runs}`, `PV -${c.lost.toFixed(0)}`.padEnd(8), `${c.turns.toFixed(1)} tours`, c.dealt.slice(0, 10).join(' '));
}
