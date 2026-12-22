import { readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { datasetsSchema, type Datasets } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { notFound } from '../errors.ts';
import { getRoomBySlug } from './progress.ts';

export type DatasetKind = keyof Datasets;

/** Taille maximale d'un jeu de données chargé en mémoire. */
export const MAX_DATASET_BYTES = 8 * 1024 * 1024;

export function roomDatasets(
  ctx: AppContext,
  slug: string,
): { roomId: number; datasets: Datasets } {
  const room = getRoomBySlug(ctx, slug);
  return { roomId: room.id, datasets: datasetsSchema.parse(JSON.parse(room.datasetsJson)) };
}

/**
 * Résout un jeu de données par son NOM DE FICHIER exact parmi ceux déclarés dans room.yaml
 * (règle de sécurité n°5 : aucun chemin fourni par le client n'est concaténé).
 */
export function resolveDataset(
  ctx: AppContext,
  slug: string,
  kind: DatasetKind,
  name: string,
): { path: string; rel: string } {
  const { datasets } = roomDatasets(ctx, slug);
  const rel = datasets[kind].find((p) => basename(p) === name);
  if (!rel) throw notFound(`Jeu de données « ${name} »`);
  const path = join(ctx.config.contentDir, 'rooms', slug, ...rel.split('/'));
  return { path, rel };
}

interface CacheEntry<T> {
  mtimeMs: number;
  size: number;
  value: T;
}

const caches = new Map<string, Map<string, CacheEntry<unknown>>>();

/** Lit et transforme un fichier, avec cache invalidé par date de modification (édition du contenu à chaud). */
export function loadCached<T>(cacheName: string, path: string, parse: (buf: Buffer) => T): T {
  let cache = caches.get(cacheName);
  if (!cache) {
    cache = new Map();
    caches.set(cacheName, cache);
  }
  const st = statSync(path);
  if (st.size > MAX_DATASET_BYTES)
    throw new Error(`Jeu de données trop volumineux (> ${MAX_DATASET_BYTES} octets) : ${path}`);
  const hit = cache.get(path);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value as T;
  const value = parse(readFileSync(path));
  cache.set(path, { mtimeMs: st.mtimeMs, size: st.size, value });
  return value;
}
