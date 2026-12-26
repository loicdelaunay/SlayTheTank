/** Un des processus de la bousculade (voir pipeline.test.ts) : entre et sort aussi vite que possible pendant une seconde. */
import { closeSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UserError } from '../src/errors.ts';
import { withLock } from '../src/lock.ts';

const [work = '', at = '0'] = process.argv.slice(2), inside = join(work, 'dedans');
while (Date.now() < Number(at)) { /* départ groupé */ }
let entered = 0;
for (let i = 0; Date.now() < Number(at) + 1000; i++) {
  try {
    await withLock(work, async () => {
      closeSync(openSync(inside, 'wx')); // échoue si quelqu'un d'autre est déjà entré
      entered++;
      await new Promise((r) => setTimeout(r, 1));
      rmSync(inside);
      if (i % 2) writeFileSync(join(work, '.lock'), '99999999'); // une commande sur deux « meurt » en laissant son verrou
    });
  } catch (e) { if (!(e instanceof UserError)) throw e; }
}
console.log(entered);
