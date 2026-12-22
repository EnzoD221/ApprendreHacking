import { request, type IncomingHttpHeaders, type IncomingMessage, type RequestOptions } from 'node:http';
import type { Duplex } from 'node:stream';
import type { ChaosKind, LabImageId } from '@mjh/shared';
import type { DockerEndpoint } from '../config.ts';
import { containerBody, endpoint as networkEndpoint, LAB_IMAGES } from './lab-images.ts';

/**
 * Client minimal de l'API Docker Engine, écrit avec `node:http` uniquement
 * (pas de dockerode : aucune dépendance native, fonctionne avec le pipe nommé de Docker Desktop sous Windows).
 *
 * Il ne sait faire que ce dont le cockpit a besoin : ping, inspect/start, exec TTY + resize (terminal),
 * et, pour les labs, créer un conteneur à partir de la liste fermée d'images, le supprimer, gérer un réseau interne.
 * Volontairement absents : pull, build, volumes, ports publiés, commande libre.
 * Les chemins sont non versionnés : le moteur utilise sa version d'API courante (Docker 29 refuse les versions < 1.44).
 */

export class DockerError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    /** Code système (ENOENT, ECONNREFUSED, EACCES…) quand le moteur est injoignable. */
    readonly sysCode: string | null = null,
  ) {
    super(message);
  }
}

/** Pourquoi Docker ne peut pas servir, pour afficher la bonne marche à suivre. */
export type DockerHealth = 'ok' | 'not_running' | 'starting' | 'denied' | 'windows_containers';

export interface ContainerInfo {
  id: string;
  name: string;
  running: boolean;
  labels: Record<string, string>;
}

export interface ManagedContainer {
  id: string;
  name: string;
  running: boolean;
  labels: Record<string, string>;
  /** Date de création, en secondes Unix. */
  createdAt: number;
}

/** Conteneur de lab à créer : que des valeurs choisies par l'API. */
export interface ContainerSpec {
  name: string;
  image: LabImageId;
  hostname: string;
  labels: Record<string, string>;
  chaos: ChaosKind[];
  network: { name: string; ip: string; alias: string };
}

export interface NetworkInfo {
  id: string;
  name: string;
  internal: boolean;
  labels: Record<string, string>;
}

export interface ExecOptions {
  cmd: string[];
  user: string;
  workingDir: string;
  env: string[];
}

export interface DockerApi {
  health(): Promise<DockerHealth>;
  inspectContainer(name: string): Promise<ContainerInfo | null>;
  startContainer(name: string): Promise<void>;
  createExec(containerId: string, opts: ExecOptions): Promise<string>;
  /** Démarre l'exec en mode TTY et renvoie le flux brut bidirectionnel (stdin/stdout fusionnés). */
  startExec(execId: string): Promise<Duplex>;
  resizeExec(execId: string, cols: number, rows: number): Promise<void>;

  /* Labs (Phase 5) */
  /** Conteneurs (arrêtés compris) qui portent TOUS ces labels. */
  listContainers(labels: Record<string, string>): Promise<ManagedContainer[]>;
  /** Labels de l'image locale, ou null si elle n'a pas été construite. */
  inspectImage(image: LabImageId): Promise<Record<string, string> | null>;
  createContainer(spec: ContainerSpec): Promise<string>;
  /** Arrête et supprime un conteneur (sans erreur s'il a déjà disparu). */
  removeContainer(id: string): Promise<void>;
  inspectNetwork(name: string): Promise<NetworkInfo | null>;
  /** Crée un réseau SANS accès extérieur (toujours « internal »). */
  createInternalNetwork(name: string, subnet: string, labels: Record<string, string>): Promise<void>;
  connectNetwork(network: string, containerId: string, ip: string, alias: string): Promise<void>;
  removeNetwork(name: string): Promise<void>;
}

const TIMEOUT_MS = 5000;
/** Créer, démarrer ou supprimer un conteneur peut être lent sur Docker Desktop. */
const SLOW_TIMEOUT_MS = 30_000;

export function createDockerClient(endpoint: DockerEndpoint): DockerApi {
  const base = (): RequestOptions =>
    endpoint.kind === 'socket'
      ? { socketPath: endpoint.path }
      : { host: endpoint.host, port: endpoint.port };

  function call<T>(method: string, path: string, body?: unknown, timeout = TIMEOUT_MS): Promise<{ status: number; data: T | null; headers: IncomingHttpHeaders }> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const req = request(
        {
          ...base(),
          method,
          path,
          headers: {
            host: 'docker',
            ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}),
          },
          timeout,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString('utf8');
            let data: T | null = null;
            if (text && (res.headers['content-type'] ?? '').includes('json')) {
              try {
                data = JSON.parse(text) as T;
              } catch {
                data = null;
              }
            }
            const status = res.statusCode ?? 0;
            if (status >= 400 && status !== 404) {
              const msg = (data as { message?: string } | null)?.message ?? text.trim();
              reject(new DockerError(status, msg || `Docker HTTP ${status}`));
              return;
            }
            resolve({ status, data, headers: res.headers });
          });
        },
      );
      req.on('timeout', () => req.destroy(new DockerError(504, 'Docker ne répond pas (délai dépassé).')));
      req.on('error', (err) => reject(err instanceof DockerError ? err : new DockerError(503, err.message, (err as NodeJS.ErrnoException).code ?? null)));
      if (payload) req.write(payload);
      req.end();
    });
  }

  return {
    async health() {
      try {
        const r = await call<unknown>('GET', '/_ping');
        if (r.status !== 200) return 'starting';
        return r.headers['ostype'] === 'windows' ? 'windows_containers' : 'ok';
      } catch (err) {
        const e = err as DockerError;
        if (e.sysCode === 'EACCES' || e.sysCode === 'EPERM') return 'denied';
        // Le pipe existe mais le moteur WSL 2 n'a pas fini de démarrer : erreur HTTP ou délai dépassé.
        return e.sysCode === null ? 'starting' : 'not_running';
      }
    },

    async inspectContainer(name) {
      const r = await call<{ Id: string; Name: string; State?: { Running?: boolean }; Config?: { Labels?: Record<string, string> | null } }>(
        'GET',
        `/containers/${encodeURIComponent(name)}/json`,
      );
      if (r.status === 404 || !r.data) return null;
      return {
        id: r.data.Id,
        name: r.data.Name.replace(/^\//, ''),
        running: r.data.State?.Running === true,
        labels: r.data.Config?.Labels ?? {},
      };
    },

    async startContainer(name) {
      const r = await call<unknown>('POST', `/containers/${encodeURIComponent(name)}/start`, undefined, SLOW_TIMEOUT_MS);
      if (r.status === 404) throw new DockerError(404, `Conteneur ${name} introuvable`);
    },

    async createExec(containerId, opts) {
      const r = await call<{ Id: string }>('POST', `/containers/${encodeURIComponent(containerId)}/exec`, {
        AttachStdin: true,
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: opts.cmd,
        User: opts.user,
        WorkingDir: opts.workingDir,
        Env: opts.env,
      });
      if (r.status === 404 || !r.data?.Id) throw new DockerError(404, 'Conteneur introuvable pour exec');
      return r.data.Id;
    },

    startExec(execId) {
      return new Promise<Duplex>((resolve, reject) => {
        const payload = JSON.stringify({ Detach: false, Tty: true });
        const req = request({
          ...base(),
          method: 'POST',
          path: `/exec/${encodeURIComponent(execId)}/start`,
          headers: {
            host: 'docker',
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(payload),
            connection: 'Upgrade',
            upgrade: 'tcp',
          },
        });
        req.setTimeout(TIMEOUT_MS, () => req.destroy(new DockerError(504, 'Docker ne répond pas (exec).')));
        req.on('upgrade', (_res: IncomingMessage, socket: Duplex, head: Buffer) => {
          req.setTimeout(0);
          if (head.length) socket.unshift(head);
          resolve(socket);
        });
        req.on('response', (res: IncomingMessage) => {
          // Pas d'upgrade : erreur Docker (exec introuvable, conteneur arrêté…).
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () =>
            reject(new DockerError(res.statusCode ?? 500, Buffer.concat(chunks).toString('utf8').trim() || 'exec refusé par Docker')),
          );
        });
        req.on('error', (err) => reject(err instanceof DockerError ? err : new DockerError(503, err.message, (err as NodeJS.ErrnoException).code ?? null)));
        req.write(payload);
        req.end();
      });
    },

    async resizeExec(execId, cols, rows) {
      await call<unknown>('POST', `/exec/${encodeURIComponent(execId)}/resize?h=${rows}&w=${cols}`);
    },

    async listContainers(labels) {
      const wanted = Object.entries(labels);
      const filters = JSON.stringify({ label: wanted.map(([k, v]) => `${k}=${v}`) });
      type Row = { Id: string; Names?: string[]; State?: string; Labels?: Record<string, string> | null; Created?: number };
      const r = await call<Row[]>('GET', `/containers/json?all=true&filters=${encodeURIComponent(filters)}`);
      return (r.data ?? [])
        .map((c) => ({
          id: c.Id,
          name: (c.Names?.[0] ?? '').replace(/^\//, ''),
          running: c.State === 'running',
          labels: c.Labels ?? {},
          createdAt: c.Created ?? 0,
        }))
        .filter((c) => wanted.every(([k, v]) => c.labels[k] === v)); // jamais confiance au seul filtre du moteur
    },

    async inspectImage(image) {
      const r = await call<{ Config?: { Labels?: Record<string, string> | null } }>('GET', `/images/${LAB_IMAGES[image].ref}/json`);
      return r.status === 404 ? null : (r.data?.Config?.Labels ?? {});
    },

    async createContainer(spec) {
      const r = await call<{ Id: string }>('POST', `/containers/create?name=${encodeURIComponent(spec.name)}`, containerBody(spec), SLOW_TIMEOUT_MS);
      if (r.status === 404 || !r.data?.Id) throw new DockerError(404, `Image ${LAB_IMAGES[spec.image].ref} ou réseau introuvable`);
      return r.data.Id;
    },

    async removeContainer(id) {
      try {
        await call<unknown>('DELETE', `/containers/${encodeURIComponent(id)}?force=true&v=true`, undefined, SLOW_TIMEOUT_MS);
      } catch (err) {
        // 409 : suppression déjà en cours.
        if (!(err instanceof DockerError && err.statusCode === 409)) throw err;
      }
    },

    async inspectNetwork(name) {
      const r = await call<{ Id: string; Name: string; Internal?: boolean; Labels?: Record<string, string> | null }>(
        'GET',
        `/networks/${encodeURIComponent(name)}`,
      );
      if (r.status === 404 || !r.data) return null;
      return { id: r.data.Id, name: r.data.Name, internal: r.data.Internal === true, labels: r.data.Labels ?? {} };
    },

    async createInternalNetwork(name, subnet, labels) {
      const body = { Name: name, Driver: 'bridge', Internal: true, Labels: labels, IPAM: { Config: [{ Subnet: subnet }] } };
      await call<unknown>('POST', '/networks/create', body, SLOW_TIMEOUT_MS);
    },

    async connectNetwork(network, containerId, ip, alias) {
      const r = await call<unknown>(
        'POST',
        `/networks/${encodeURIComponent(network)}/connect`,
        { Container: containerId, EndpointConfig: networkEndpoint({ ip, alias }) },
        SLOW_TIMEOUT_MS,
      );
      if (r.status === 404) throw new DockerError(404, `Réseau ${network} introuvable`);
    },

    async removeNetwork(name) {
      await call<unknown>('DELETE', `/networks/${encodeURIComponent(name)}`, undefined, SLOW_TIMEOUT_MS);
    },
  };
}

/** Message d'aide en français, selon la cause. */
export function dockerHelp(health: Exclude<DockerHealth, 'ok'>, inContainer = false): string {
  if (inContainer) {
    return "Docker n'est pas accessible quand l'API tourne elle-même dans Docker : lance le cockpit avec « pnpm dev ».";
  }
  switch (health) {
    case 'not_running':
      return "Docker ne répond pas. Lance Docker Desktop, attends « Engine running », puis réessaie.";
    case 'starting':
      return 'Docker Desktop est en cours de démarrage. Attends « Engine running », puis réessaie.';
    case 'denied':
      return "Accès à Docker refusé. Sous Windows, ajoute ton compte au groupe local « docker-users », puis rouvre ta session.";
    case 'windows_containers':
      return 'Docker Desktop est en mode conteneurs Windows. Clic droit sur son icône, puis « Switch to Linux containers ».';
  }
}
