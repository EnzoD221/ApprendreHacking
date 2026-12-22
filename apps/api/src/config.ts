import { join } from 'node:path';
import { z } from 'zod';
import { findRepoRoot } from '@mjh/db';

/**
 * Configuration validée au démarrage.
 * Règle de sécurité n°1 : l'API n'écoute QUE sur 127.0.0.1, sauf dans un conteneur
 * (MJH_IN_CONTAINER=1) où l'isolation est assurée par Docker Compose (aucun port publié pour l'API).
 */
const envSchema = z.object({
  MJH_API_HOST: z.string().default('127.0.0.1'),
  MJH_API_PORT: z.coerce.number().int().min(1024).max(65535).default(4000),
  MJH_IN_CONTAINER: z.enum(['0', '1']).default('0'),
  MJH_TZ: z.string().optional(),
  MJH_CONTENT_DIR: z.string().optional(),
  MJH_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Accès au moteur Docker : npipe:// (Windows), unix:// (Linux/macOS) ou tcp://127.0.0.1:<port>. */
  MJH_DOCKER_HOST: z.string().optional(),
  /** Nom du conteneur AttackBox (créé par « pnpm lab:up »). */
  MJH_ATTACKBOX: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/)
    .default('mjh-attackbox'),
  /** Origines autorisées à ouvrir le WebSocket du terminal (séparées par des virgules). */
  MJH_WEB_ORIGINS: z.string().default('http://127.0.0.1:3000,http://localhost:3000'),
  /** Ollama local (Phase 4, facultatif) : http://127.0.0.1:<port>, ou « off » pour le désactiver. */
  MJH_OLLAMA_URL: z.string().default('http://127.0.0.1:11434'),
});

export type DockerEndpoint = { kind: 'socket'; path: string } | { kind: 'tcp'; host: string; port: number };

/**
 * Interprète MJH_DOCKER_HOST. Par défaut : le pipe nommé de Docker Desktop sous Windows,
 * le socket Unix ailleurs. Une adresse TCP n'est acceptée que sur la boucle locale.
 */
export function parseDockerHost(value: string | undefined, platform: NodeJS.Platform = process.platform): DockerEndpoint {
  const raw = value?.trim() || (platform === 'win32' ? 'npipe:////./pipe/docker_engine' : 'unix:///var/run/docker.sock');
  if (raw.startsWith('npipe://')) {
    // npipe:////./pipe/docker_engine → \\.\pipe\docker_engine
    const rest = raw.slice('npipe://'.length).replace(/\//g, '\\');
    return { kind: 'socket', path: rest.startsWith('\\\\') ? rest : `\\\\${rest.replace(/^\\+/, '')}` };
  }
  if (raw.startsWith('unix://')) return { kind: 'socket', path: raw.slice('unix://'.length) };
  if (raw.startsWith('tcp://')) {
    const url = new URL(raw.replace(/^tcp:/, 'http:'));
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      throw new Error(`MJH_DOCKER_HOST=${raw} refusé : seul un moteur Docker local (127.0.0.1) est autorisé.`);
    }
    return { kind: 'tcp', host: url.hostname === 'localhost' ? '127.0.0.1' : url.hostname, port: Number(url.port || 2375) };
  }
  throw new Error(`MJH_DOCKER_HOST=${raw} non reconnu (npipe://, unix:// ou tcp://127.0.0.1:<port>).`);
}

/** Ollama n'est accepté que sur la boucle locale : les échanges du lab ne quittent jamais la machine. */
export function parseOllamaUrl(value: string, inContainer = false): string | null {
  const raw = value.trim();
  if (raw === '' || raw === 'off') return null;
  const refused = new Error(`MJH_OLLAMA_URL=${raw} refusé : adresse attendue http://127.0.0.1:<port>, ou « off ».`);
  if (!URL.canParse(raw)) throw refused;
  const url = new URL(raw);
  const hosts = ['127.0.0.1', 'localhost', '[::1]', ...(inContainer ? ['host.docker.internal'] : [])];
  if (url.protocol !== 'http:' || !hosts.includes(url.hostname) || url.username || url.pathname !== '/') throw refused;
  return url.origin;
}

export interface AppConfig {
  host: string;
  port: number;
  inContainer: boolean;
  timeZone: string;
  contentDir: string;
  logLevel: string;
  docker: DockerEndpoint;
  attackboxContainer: string;
  webOrigins: string[];
  ollamaUrl: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Configuration invalide : ${parsed.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')}`);
  }
  const e = parsed.data;
  const inContainer = e.MJH_IN_CONTAINER === '1';
  const allowedHosts = inContainer ? ['127.0.0.1', '0.0.0.0'] : ['127.0.0.1'];
  if (!allowedHosts.includes(e.MJH_API_HOST)) {
    throw new Error(
      `Refus de démarrer : MJH_API_HOST=${e.MJH_API_HOST}. L'API doit écouter sur 127.0.0.1 (règle de sécurité locale).`,
    );
  }
  return {
    host: e.MJH_API_HOST,
    port: e.MJH_API_PORT,
    inContainer,
    timeZone: e.MJH_TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    contentDir: e.MJH_CONTENT_DIR ?? join(findRepoRoot(), 'content'),
    logLevel: e.MJH_LOG_LEVEL,
    docker: parseDockerHost(e.MJH_DOCKER_HOST),
    attackboxContainer: e.MJH_ATTACKBOX,
    webOrigins: e.MJH_WEB_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
    ollamaUrl: parseOllamaUrl(e.MJH_OLLAMA_URL, inContainer),
  };
}
