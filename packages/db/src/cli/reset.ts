import { existsSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { openDb } from '../client.ts';
import { defaultDbPath } from '../paths.ts';

/** Supprime la base locale (toute la progression !) puis la recrée vide. */
const path = defaultDbPath();
const force = process.argv.includes('--yes');

if (!force) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `⚠ Ceci efface TOUTE ta progression (${path}).\nTape « reset » pour confirmer : `,
  );
  rl.close();
  if (answer.trim() !== 'reset') {
    console.log('Annulé.');
    process.exit(0);
  }
}

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  if (existsSync(path + suffix)) rmSync(path + suffix);
}
openDb({ path, migrate: true }).$client.close();
console.log('✔ Base recréée. Lance « pnpm content:sync » pour recharger les rooms.');
