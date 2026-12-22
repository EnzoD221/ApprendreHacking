import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Remonte l'arborescence jusqu'à la racine du monorepo (présence de pnpm-workspace.yaml). */
export function findRepoRoot(start: string = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('Racine du dépôt introuvable (pnpm-workspace.yaml absent).');
    dir = parent;
  }
}

export function defaultDbPath(): string {
  const fromEnv = process.env['MJH_DB_PATH'];
  // Un chemin relatif est résolu depuis la racine du dépôt (et non le dossier courant du script pnpm).
  if (fromEnv && fromEnv.trim() !== '') return resolve(findRepoRoot(), fromEnv);
  return join(findRepoRoot(), 'data', 'monjeuhack.db');
}

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
