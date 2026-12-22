import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MAX_ARTIFACT_BYTES = 1024 * 1024;

/** Liste des artefacts (fichiers texte) fournis avec une room. */
export function listArtifacts(contentDir: string, slug: string): string[] {
  const dir = join(contentDir, 'rooms', slug, 'artifacts');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isFile())
    .sort();
}

/**
 * Lit un artefact par son NOM EXACT dans la liste autorisée : aucun chemin fourni par le client
 * n'est jamais concaténé tel quel (pas de path traversal possible ici).
 */
export function readArtifact(contentDir: string, slug: string, name: string): string | null {
  if (!listArtifacts(contentDir, slug).includes(name)) return null;
  const path = join(contentDir, 'rooms', slug, 'artifacts', name);
  if (statSync(path).size > MAX_ARTIFACT_BYTES) return null;
  return readFileSync(path, 'utf8');
}
