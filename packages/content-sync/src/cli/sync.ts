import { join } from 'node:path';
import { findRepoRoot, openDb } from '@mjh/db';
import { ContentError } from '../load.ts';
import { syncContent } from '../sync.ts';

const contentDir = join(findRepoRoot(), 'content');
const db = openDb({ migrate: true });
try {
  const r = syncContent(db, contentDir);
  console.log(`✔ Synchronisation terminée (${contentDir})`);
  if (r.created.length) console.log(`  + créées      : ${r.created.join(', ')}`);
  if (r.updated.length) console.log(`  ~ mises à jour: ${r.updated.join(', ')}`);
  if (r.unchanged.length) console.log(`  = inchangées  : ${r.unchanged.join(', ')}`);
  if (r.unpublished.length) console.log(`  - dépubliées  : ${r.unpublished.join(', ')}`);
  if (r.removedTasks.length) console.log(`  ⚠ tâches supprimées (progression associée perdue) : ${r.removedTasks.join(', ')}`);
} catch (err) {
  if (err instanceof ContentError) {
    console.error(`✖ ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
} finally {
  db.$client.close();
}
