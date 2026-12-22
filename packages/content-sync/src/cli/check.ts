import { join } from 'node:path';
import { findRepoRoot } from '@mjh/db';
import { ContentError, loadAllRooms, loadCheatsheets, loadProbes } from '../load.ts';
import { checkCheatsheetRefs } from '../sync.ts';

try {
  const contentDir = join(findRepoRoot(), 'content');
  const rooms = loadAllRooms(contentDir);
  const sheets = loadCheatsheets(contentDir);
  checkCheatsheetRefs(rooms, sheets.map((s) => s.id));
  for (const r of rooms) console.log(`✔ ${r.spec.slug} (${r.tasks.length} tâches)`);
  console.log(`✔ ${sheets.length} cheat-sheet(s) : ${sheets.map((s) => s.id).join(', ')}`);
  const probes = loadProbes(contentDir);
  console.log(`✔ ${probes.length} sonde(s) adversariale(s) en ${new Set(probes.map((p) => p.family)).size} familles`);
} catch (err) {
  if (!(err instanceof ContentError)) throw err;
  console.error(`✖ ${err.message}`);
  process.exitCode = 1;
}
