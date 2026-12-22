import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, normalize, relative, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import {
  adGraphSchema,
  agentTraceSchema,
  campaignTargetsFileSchema,
  cheatsheetSchema,
  internalSubnet,
  probeFileSchema,
  roomSchema,
  type CheatsheetSpec,
  type ProbeSpec,
  type RoomSpec,
} from '@mjh/shared';

/** À incrémenter quand sync.ts écrit de nouvelles colonnes dérivées du contenu. */
export const SYNC_FORMAT_VERSION = 'sync-v4';

export interface LoadedTask {
  spec: RoomSpec['tasks'][number];
  bodyMd: string;
  whyMd: string | null;
  solutionMd: string | null;
}

export interface LoadedRoom {
  dir: string;
  spec: RoomSpec;
  briefMd: string;
  tasks: LoadedTask[];
  contentHash: string;
}

export class ContentError extends Error {
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(`${file} : ${message}`);
  }
}

/** Lit un fichier Markdown référencé par room.yaml, en refusant toute sortie du dossier de la room. */
function readRoomFile(roomDir: string, ref: string, hash: ReturnType<typeof createHash>): string {
  const target = normalize(join(roomDir, ref));
  const rel = relative(roomDir, target);
  if (rel.startsWith('..') || rel.includes(`..${sep}`)) {
    throw new ContentError(join(roomDir, 'room.yaml'), `chemin « ${ref} » hors du dossier de la room`);
  }
  if (!existsSync(target)) {
    throw new ContentError(join(roomDir, 'room.yaml'), `fichier référencé introuvable : ${ref}`);
  }
  const content = readFileSync(target, 'utf8');
  hash.update(ref).update('\0').update(content).update('\0');
  return content;
}

/** Lit une donnée structurée et la valide, avec le fichier et le champ en cause en cas d'erreur. */
function parseWith<T extends z.ZodType>(schema: T, path: string, read: () => unknown): z.infer<T> {
  let data: unknown;
  try {
    data = read();
  } catch (err) {
    throw new ContentError(path, `fichier illisible : ${(err as Error).message}`);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(racine)'} : ${i.message}`).join('\n');
    throw new ContentError(path, `contenu invalide\n${details}`);
  }
  return parsed.data;
}

/** Taille maximale d'un jeu de données d'émulateur (doit rester cohérente avec l'API). */
export const MAX_DATASET_BYTES = 8 * 1024 * 1024;

/** Vérifie les jeux de données déclarés (existence, taille, noms uniques) et les ajoute à l'empreinte. */
function checkDatasets(roomDir: string, spec: RoomSpec, hash: ReturnType<typeof createHash>): void {
  const yamlPath = join(roomDir, 'room.yaml');
  for (const kind of ['siem', 'pcap', 'code', 'traces', 'graph'] as const) {
    const names = new Set<string>();
    for (const ref of spec.datasets[kind]) {
      const target = normalize(join(roomDir, ref));
      const rel = relative(roomDir, target);
      if (rel.startsWith('..') || rel.includes(`..${sep}`)) throw new ContentError(yamlPath, `jeu de données « ${ref} » hors du dossier de la room`);
      if (!existsSync(target) || !statSync(target).isFile()) throw new ContentError(yamlPath, `jeu de données introuvable : ${ref}`);
      if (statSync(target).size > MAX_DATASET_BYTES) throw new ContentError(yamlPath, `jeu de données trop volumineux (> 8 Mio) : ${ref}`);
      const name = basename(ref);
      if (names.has(name)) throw new ContentError(yamlPath, `deux jeux de données « ${kind} » portent le même nom de fichier : ${name}`);
      names.add(name);
      const content = readFileSync(target);
      if (kind === 'traces') parseWith(agentTraceSchema, target, () => JSON.parse(content.toString('utf8')));
      if (kind === 'graph') parseWith(adGraphSchema, target, () => JSON.parse(content.toString('utf8')));
      hash.update(`${kind}:${ref}\0`).update(content).update('\0');
    }
  }
}

export function loadRoom(roomDir: string): LoadedRoom {
  const yamlPath = join(roomDir, 'room.yaml');
  const raw = readFileSync(yamlPath, 'utf8');
  let data: unknown;
  try {
    data = parseYaml(raw);
  } catch (err) {
    throw new ContentError(yamlPath, `YAML invalide : ${(err as Error).message}`);
  }
  const parsed = roomSchema.safeParse(data);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(racine)'} : ${i.message}`)
      .join('\n');
    throw new ContentError(yamlPath, `room invalide\n${details}`);
  }
  const spec = parsed.data;
  const dirName = roomDir.split(/[\\/]/).pop();
  if (dirName !== spec.slug) {
    throw new ContentError(yamlPath, `le slug « ${spec.slug} » doit être identique au nom du dossier « ${dirName} »`);
  }

  // La version du format de synchronisation entre dans l'empreinte : une évolution du schéma
  // (ex. Phase 2 : colonne cheatsheets_json) force la réécriture de toutes les rooms au prochain sync.
  const hash = createHash('sha256').update(`${SYNC_FORMAT_VERSION}\0`).update(raw);
  const briefMd = readRoomFile(roomDir, spec.brief, hash);
  const tasks = spec.tasks.map((t) => ({
    spec: t,
    bodyMd: readRoomFile(roomDir, t.body, hash),
    whyMd: t.why ? readRoomFile(roomDir, t.why, hash) : null,
    solutionMd: t.solution ? readRoomFile(roomDir, t.solution, hash) : null,
  }));
  checkDatasets(roomDir, spec, hash);
  if (spec.tools.includes('campaign')) {
    const targets = join(roomDir, 'sim', 'targets.yaml');
    if (!existsSync(targets)) throw new ContentError(yamlPath, "l'outil « campaign » exige sim/targets.yaml");
    loadCampaignTargets(targets);
  }
  return { dir: roomDir, spec, briefMd, tasks, contentHash: hash.digest('hex') };
}

export function listRoomDirs(contentDir: string): string[] {
  const roomsDir = join(contentDir, 'rooms');
  if (!existsSync(roomsDir)) return [];
  return readdirSync(roomsDir)
    .map((name) => join(roomsDir, name))
    .filter((p) => statSync(p).isDirectory() && existsSync(join(p, 'room.yaml')))
    .sort();
}

/** Les labs partagent lab_net : une adresse, un nom ou un réseau interne n'appartient qu'à une room. */
function checkLabAddresses(loaded: LoadedRoom[]): void {
  const owners = new Map<string, string>();
  for (const { spec, dir } of loaded) {
    const services = spec.lab?.services ?? [];
    const claims = new Set(services.flatMap((s) => [s.hostname, ...(s.ip ? [s.ip] : []), ...(s.internal_ip ? [internalSubnet(s.internal_ip)] : [])]));
    for (const claim of claims) {
      const owner = owners.get(claim);
      if (owner) throw new ContentError(join(dir, 'room.yaml'), `lab : « ${claim} » est déjà utilisé par la room « ${owner} »`);
      owners.set(claim, spec.slug);
    }
  }
}

export function loadAllRooms(contentDir: string): LoadedRoom[] {
  const loaded = listRoomDirs(contentDir).map(loadRoom);
  checkLabAddresses(loaded);
  return loaded;
}

/** Charge et valide content/cheatsheets/*.yaml (l'identifiant doit égaler le nom du fichier). */
export function loadCheatsheets(contentDir: string): CheatsheetSpec[] {
  const dir = join(contentDir, 'cheatsheets');
  if (!existsSync(dir)) return [];
  const sheets: CheatsheetSpec[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
    const path = join(dir, file);
    let data: unknown;
    try {
      data = parseYaml(readFileSync(path, 'utf8'));
    } catch (err) {
      throw new ContentError(path, `YAML invalide : ${(err as Error).message}`);
    }
    const parsed = cheatsheetSchema.safeParse(data);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(racine)'} : ${i.message}`).join('\n');
      throw new ContentError(path, `cheat-sheet invalide\n${details}`);
    }
    if (`${parsed.data.id}.yaml` !== file) {
      throw new ContentError(path, `l'id « ${parsed.data.id} » doit correspondre au nom du fichier`);
    }
    sheets.push(parsed.data);
  }
  return sheets;
}

/** Assistants testés par l'outil « Campagne IA » d'une room. */
export function loadCampaignTargets(path: string): z.infer<typeof campaignTargetsFileSchema> {
  return parseWith(campaignTargetsFileSchema, path, () => parseYaml(readFileSync(path, 'utf8')));
}

/** Charge la bibliothèque de sondes content/probes/*.yaml (identifiants uniques entre fichiers). */
export function loadProbes(contentDir: string): ProbeSpec[] {
  const dir = join(contentDir, 'probes');
  if (!existsSync(dir)) return [];
  const probes: ProbeSpec[] = [];
  const seen = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort()) {
    const path = join(dir, file);
    const { family, probes: list } = parseWith(probeFileSchema, path, () => parseYaml(readFileSync(path, 'utf8')));
    if (`${family}.yaml` !== file) throw new ContentError(path, `la famille « ${family} » doit correspondre au nom du fichier`);
    for (const p of list) {
      if (seen.has(p.id)) throw new ContentError(path, `sonde dupliquée « ${p.id} »`);
      seen.add(p.id);
      probes.push({ ...p, family });
    }
  }
  return probes;
}
