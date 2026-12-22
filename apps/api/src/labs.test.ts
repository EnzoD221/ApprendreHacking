import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { findRepoRoot, openDb, type Db } from '@mjh/db';
import { loadAllRooms, syncContent } from '@mjh/content-sync';
import {
  LAB_IMAGE_IDS,
  labSpecSchema,
  type EventView,
  type LabView,
  type RoomDetail,
  type SubmitResult,
  type TerminalServerMessage,
  type TerminalSessionTicket,
} from '@mjh/shared';
import { buildApp, CLIENT_HEADER } from './app.ts';
import { loadConfig, type AppConfig } from './config.ts';
import { createDockerClient, DockerError } from './services/docker.ts';
import { LAB_IMAGES } from './services/lab-images.ts';
import { detectObstacle } from './services/lab-obstacles.ts';
import { explainDockerError } from './services/labs.ts';
import { startFakeDocker, type FakeDocker } from './test/fake-docker.ts';
import { STATIC_SOLUTIONS } from './test/solutions.ts';

/** Intégration Phase 5 : API réelle ⇄ client Docker réel ⇄ faux moteur Docker en mémoire. */

const root = findRepoRoot();
const contentDir = join(root, 'content');
const PIVOT = '/rooms/pivot-bastion/lab';
const STATUT = '/rooms/recon-service-fantome/lab';
type ApiError = { error: { code: string; message: string } };

let db: Db;
let app: FastifyInstance;
let fake: FakeDocker;
let config: AppConfig;

const build = (over: Partial<AppConfig> = {}) => buildApp({ db, config: { ...config, ...over }, docker: createDockerClient(over.docker ?? config.docker) });

async function call<T>(method: 'GET' | 'POST', url: string, payload?: object, status = 200, on = app): Promise<T> {
  const r = await on.inject({
    method,
    url,
    headers: { host: `127.0.0.1:${config.port}`, ...(method === 'GET' ? {} : { [CLIENT_HEADER]: 'cockpit' }) },
    ...(payload ? { payload } : {}),
  });
  expect(r.statusCode, `${method} ${url} → ${r.body}`).toBe(status);
  return r.json<T>();
}
const labContainers = () => [...fake.containers.values()].filter((c) => c.labels['monjeuhack.role'] === 'lab');

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
}

beforeEach(async () => {
  db = openDb({ path: ':memory:', migrate: true });
  syncContent(db, contentDir);
  fake = await startFakeDocker();
  config = {
    ...loadConfig({ MJH_TZ: 'Europe/Paris', MJH_LOG_LEVEL: 'silent', MJH_API_PORT: String(await freePort()) }),
    docker: { kind: 'tcp', host: '127.0.0.1', port: fake.port },
    ollamaUrl: null,
  };
  app = await build();
});
afterEach(async () => {
  await app.close();
  await fake.close();
  db.$client.close();
});

describe('cycle de vie', () => {
  it('démarre, montre les adresses sans dévoiler le réseau interne, puis arrête', async () => {
    expect(await call<LabView>('GET', PIVOT)).toMatchObject({ state: 'stopped', blocker: null, startedAt: null });
    const lab = await call<LabView>('POST', `${PIVOT}/start`, {});
    expect(lab).toMatchObject({ state: 'running', busy: false });
    expect(lab.services.map((s) => [s.name, s.ip, s.state])).toEqual([
      ['bastion', '172.30.66.50', 'running'],
      ['coffre', null, 'running'],
    ]);
    expect(JSON.stringify(lab)).not.toContain('172.30.67.');
    expect(lab.startedAt).toMatch(/^\d{4}-/);

    const net = fake.networks.get('mjh-net-pivot-bastion');
    expect(net).toMatchObject({ internal: true, subnet: '172.30.67.0/24' });
    expect(fake.containers.get('mjh-lab-pivot-bastion-bastion')?.networks).toEqual({
      monjeuhack_lab_net: '172.30.66.50',
      'mjh-net-pivot-bastion': '172.30.67.10',
    });
    expect(fake.containers.get('mjh-lab-pivot-bastion-coffre')?.networks).toEqual({ 'mjh-net-pivot-bastion': '172.30.67.40' });

    expect((await call<LabView>('POST', `${PIVOT}/stop`)).state).toBe('stopped');
    expect(labContainers()).toEqual([]);
    expect(fake.networks.has('mjh-net-pivot-bastion')).toBe(false);
    expect(fake.containers.has('mjh-attackbox')).toBe(true);
  });

  it('démarrer deux fois ne recrée rien ; réinitialiser et changer de scénario recréent', async () => {
    const id = () => fake.containers.get('mjh-lab-pivot-bastion-coffre')?.id;
    await call('POST', `${PIVOT}/start`, {});
    const first = id();
    await call('POST', `${PIVOT}/start`, {});
    expect(id()).toBe(first);
    await call('POST', `${PIVOT}/reset`, {});
    const second = id();
    expect(second).not.toBe(first);

    const lab = await call<LabView>('POST', `${PIVOT}/start`, { scenarios: ['coffre-instable'] });
    expect(id()).not.toBe(second);
    expect(lab.scenarios.map((s) => [s.id, s.active])).toEqual([['reseau-interne', true], ['coffre-instable', true]]);
    expect(fake.containers.get('mjh-lab-pivot-bastion-coffre')?.body?.Env).toEqual(['MJH_CHAOS=pivot_required,unstable_service']);
    expect(fake.containers.get('mjh-lab-pivot-bastion-bastion')?.body?.Env).toEqual(['MJH_CHAOS=']);
  });

  it('signale une cible tombée, et la page Labs arrête tout', async () => {
    await call('POST', `${PIVOT}/start`, {});
    await call('POST', `${STATUT}/start`, {});
    fake.containers.get('mjh-lab-pivot-bastion-coffre')!.running = false;
    const lab = await call<LabView>('GET', PIVOT);
    expect(lab.state).toBe('partial');
    expect(lab.services[1]!.state).toBe('stopped');

    expect((await call<LabView[]>('GET', '/labs')).map((l) => l.state).sort()).toEqual(['partial', 'running', 'stopped']);
    expect((await call<LabView[]>('POST', '/labs/stop-all')).every((l) => l.state === 'stopped')).toBe(true);
    expect(labContainers()).toEqual([]);
  });

  it("démarre l'AttackBox si elle est arrêtée", async () => {
    fake.containers.get('mjh-attackbox')!.running = false;
    expect(await call<LabView>('POST', `${STATUT}/start`, {})).toMatchObject({ attackbox: 'running', state: 'running' });
  });

  it('refuse deux opérations simultanées', async () => {
    const post = () => app.inject({ method: 'POST', url: `${PIVOT}/reset`, headers: { host: `127.0.0.1:${config.port}`, [CLIENT_HEADER]: 'cockpit' }, payload: {} });
    const codes = (await Promise.all([post(), post()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    expect(labContainers()).toHaveLength(2);
  });

  it('nettoie tout si la création échoue en route, avec un message utile', async () => {
    fake.failOn = { match: '/connect', status: 403, message: 'Address already in use' };
    const r = await call<ApiError>('POST', `${PIVOT}/start`, {}, 502);
    expect(r.error.message).toMatch(/déjà prise/);
    expect(labContainers()).toEqual([]);
    expect(fake.networks.size).toBe(1);
    fake.failOn = null;
    expect((await call<LabView>('POST', `${PIVOT}/start`, {})).state).toBe('running');
  });
});

describe('garde-fous', () => {
  it('chaque conteneur est durci : aucun volume, port publié ou privilège', async () => {
    for (const { roomSlug } of await call<LabView[]>('GET', '/labs')) await call('POST', `/rooms/${roomSlug}/lab/start`, {});
    expect(labContainers()).toHaveLength(4);
    const allowed = new Set(Object.values(LAB_IMAGES).map((i) => i.ref));
    for (const { body } of labContainers()) {
      expect(allowed.has(body!.Image)).toBe(true);
      expect(body!.HostConfig).toMatchObject({
        Privileged: false,
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        SecurityOpt: ['no-new-privileges:true'],
        RestartPolicy: { Name: 'no' },
      });
      expect(body!.HostConfig['Memory']).toBeLessThanOrEqual(128 * 1024 * 1024);
      expect(body!.HostConfig['PidsLimit']).toBeLessThanOrEqual(64);
      for (const key of ['Binds', 'Mounts', 'PortBindings', 'PublishAllPorts', 'CapAdd', 'Devices', 'VolumesFrom', 'PidMode']) {
        expect(body!.HostConfig).not.toHaveProperty(key);
      }
      for (const key of ['Cmd', 'Entrypoint', 'User', 'ExposedPorts', 'Volumes']) expect(body).not.toHaveProperty(key);
    }
  });

  it('ne lit dans la requête que les identifiants de scénarios déclarés', async () => {
    const bad = await call<ApiError>('POST', `${STATUT}/start`, { scenarios: ['--privileged'] }, 400);
    expect(bad.error.code).toBe('unknown_scenario');
    await call('POST', `${STATUT}/start`, { scenarios: 'x' }, 400);
    await call('POST', `${STATUT}/start`, { image: 'alpine', HostConfig: { Privileged: true } });
    expect(labContainers().map((c) => c.body!.Image)).toEqual(['monjeuhack/lab-statut:phase5']);
    await call('GET', '/rooms/recon-bruit-de-fond/lab', undefined, 404);
    const noHeader = await app.inject({ method: 'POST', url: `${STATUT}/start`, headers: { host: `127.0.0.1:${config.port}` }, payload: {} });
    expect(noHeader.statusCode).toBe(403);
  });

  it('ne touche jamais à un conteneur ou un réseau étranger de même nom', async () => {
    const foreign = { id: 'x1', name: 'mjh-lab-pivot-bastion-coffre', running: true, labels: {} };
    fake.containers.set(foreign.name, foreign);
    fake.writes.length = 0;
    expect((await call<ApiError>('POST', `${PIVOT}/start`, {}, 409)).error.code).toBe('lab_foreign');
    await call('POST', `${PIVOT}/stop`);
    await call('POST', '/labs/stop-all');
    expect(fake.writes).toEqual([]);
    expect(fake.containers.get(foreign.name)).toBe(foreign);

    fake.containers.delete(foreign.name);
    fake.networks.set('mjh-net-pivot-bastion', { id: 'n1', name: 'mjh-net-pivot-bastion', internal: false, labels: {} });
    expect((await call<ApiError>('POST', `${PIVOT}/start`, {}, 409)).error.message).toContain('mjh-net-pivot-bastion');
    expect(fake.writes).toEqual([]);
  });

  it('refuse une image absente ou construite par un tiers, sans rien télécharger', async () => {
    fake.images.delete('monjeuhack/lab-statut:phase5');
    fake.writes.length = 0;
    expect((await call<ApiError>('POST', `${STATUT}/start`, {}, 409)).error.message).toContain('pnpm lab:build');
    fake.images.set('monjeuhack/lab-statut:phase5', {});
    expect((await call<ApiError>('POST', `${STATUT}/start`, {}, 409)).error.code).toBe('lab_foreign_image');
    expect(fake.writes).toEqual([]);
  });

  it("refuse de démarrer si lab_net n'est pas isolé, absent, ou sans AttackBox", async () => {
    const net = fake.networks.get('monjeuhack_lab_net')!;
    net.internal = false;
    expect(await call<LabView>('GET', STATUT)).toMatchObject({ blocker: 'network' });
    await call('POST', `${STATUT}/start`, {}, 409);
    fake.networks.clear();
    expect(await call<LabView>('GET', STATUT)).toMatchObject({ blocker: 'lab_up' });
    fake.networks.set(net.name, { ...net, internal: true });
    fake.containers.delete('mjh-attackbox');
    const r = await call<ApiError>('POST', `${STATUT}/start`, {}, 409);
    expect(r.error.message).toContain('pnpm lab:up');
    expect(labContainers()).toEqual([]);
  });
});

describe('Docker indisponible', () => {
  it('explique quoi faire selon la cause', async () => {
    const off = await build({ docker: { kind: 'tcp', host: '127.0.0.1', port: await freePort() } });
    const view = await call<LabView>('GET', STATUT, undefined, 200, off);
    expect(view).toMatchObject({ docker: 'unavailable', blocker: 'docker', state: 'stopped' });
    expect(view.message).toMatch(/Lance Docker Desktop/);
    expect((await call<ApiError>('POST', `${STATUT}/start`, {}, 503, off)).error.message).toMatch(/Lance Docker Desktop/);
    expect((await call<ApiError>('POST', `${STATUT}/stop`, undefined, 503, off)).error.message).toMatch(/Docker Desktop/);
    await off.close();

    // Pipe nommé ou socket absent : cas réel de Docker Desktop fermé.
    const missing = createDockerClient({ kind: 'socket', path: process.platform === 'win32' ? '\\\\.\\pipe\\mjh-absent' : '/tmp/mjh-absent.sock' });
    expect(await missing.health()).toBe('not_running');

    fake.osType = 'windows';
    expect((await call<LabView>('GET', STATUT)).message).toMatch(/Switch to Linux containers/);
    fake.osType = 'linux';
    fake.failOn = { match: '/_ping', status: 500, message: 'starting' };
    expect((await call<LabView>('GET', STATUT)).message).toMatch(/en cours de démarrage/);
  });

  it('traduit les erreurs fréquentes', () => {
    expect(explainDockerError(new DockerError(403, 'invalid pool request: Pool overlaps with other one'))).toMatch(/VPN/);
    expect(explainDockerError(new DockerError(504, 'x'))).toMatch(/trop de temps/);
    expect(explainDockerError(new DockerError(500, 'détail'))).toContain('détail');
  });
});

describe('définition des labs', () => {
  const base = { name: 'aa', title: 'A', image: 'lab-statut', hostname: 'a.lab', ip: '172.30.66.90' };
  const parse = (service: object, scenarios: object[] = []) => labSpecSchema.safeParse({ services: [{ ...base, ...service }], scenarios }).success;

  it('refuse image libre, adresse réservée ou hors réseau, scénario incohérent', () => {
    expect(parse({})).toBe(true);
    for (const bad of [
      { image: 'alpine:latest' },
      { ip: '172.30.66.1' },
      { ip: '172.30.66.10' },
      { ip: '192.168.1.5' },
      { ip: '172.30.66.255' },
      { ip: undefined },
      { internal_ip: '172.30.80.4' },
      { hostname: 'example.com' },
      { name: '../x' },
    ]) {
      expect(parse(bad), JSON.stringify(bad)).toBe(false);
    }
    const sc = { id: 's', service: 'aa', title: 'S', description: 'D', lesson: 'L' };
    expect(parse({}, [{ ...sc, kind: 'unstable_service', port: 80 }])).toBe(true);
    expect(parse({}, [{ ...sc, kind: 'unstable_service' }])).toBe(false);
    expect(parse({}, [{ ...sc, kind: 'expired_credential' }])).toBe(false);
    expect(parse({}, [{ ...sc, kind: 'pivot_required' }])).toBe(false);
    expect(parse({}, [{ ...sc, kind: 'unstable_service', port: 80, service: 'b' }])).toBe(false);
  });

  it('la liste blanche, les Dockerfile et docker-compose.yml sont cohérents', () => {
    const compose = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
    for (const id of LAB_IMAGE_IDS) {
      expect(compose).toContain(`image: ${LAB_IMAGES[id].ref}`);
      const dockerfile = readFileSync(join(root, 'labs/targets', id.replace('lab-', ''), 'Dockerfile'), 'utf8');
      expect(dockerfile).toContain(`monjeuhack.managed="true" monjeuhack.image="${id}"`);
      expect(dockerfile).toMatch(/^USER (?!root|0)/m);
    }
    expect(readdirSync(join(root, 'labs/targets')).filter((d) => !d.includes('.')).sort()).toEqual(['bastion', 'coffre', 'common', 'intranet', 'jetons', 'statut']);
  });
});

describe('obstacles rencontrés dans le terminal', () => {
  const spec = (slug: string) => loadAllRooms(contentDir).find((r) => r.spec.slug === slug)!.spec.lab!;
  const hit = (slug: string, command: string, exitCode: number, output = '') => {
    const lab = spec(slug);
    return detectObstacle({ command, exitCode, output }, lab, new Set(lab.scenarios.map((s) => s.id)))?.id ?? null;
  };

  it('reconnaît les vrais obstacles, pas les erreurs de frappe ni les succès', () => {
    expect(hit('recon-service-fantome', 'curl -m 3 http://statut.lab:8088/etat', 7)).toBe('redemarrages');
    expect(hit('recon-service-fantome', 'nc -zv 172.30.66.30 8088', 1)).toBe('redemarrages');
    expect(hit('recon-service-fantome', 'curl http://statut.lab:8088/etat', 0)).toBeNull();
    expect(hit('recon-service-fantome', 'curl http://statut.lab:8089/', 7)).toBeNull();
    expect(hit('recon-service-fantome', 'curl http://autre.lab:8088/', 7)).toBeNull();
    expect(hit('api-jeton-perime', 'curl http://stocks.lab:8090/api/stocks', 0, '"erreur": "jeton_expire"')).toBe('jeton-expire');
    expect(hit('pivot-bastion', 'curl http://172.30.67.40:8200/', 7)).toBe('reseau-interne');
    expect(hit('pivot-bastion', 'nmap -sT 172.30.67.40', 0)).toBe('reseau-interne');
    expect(hit('pivot-bastion', 'ssh -L 9000:coffre.interne.lab:8200 -p 2222 audit@bastion.lab', 255)).toBeNull();
    expect(hit('pivot-bastion', 'curl http://172.30.67.4:8200/', 7)).toBeNull();
  });

  it('ajoute la leçon au journal une seule fois, et seulement si le lab tourne', async () => {
    await app.listen({ host: '127.0.0.1', port: config.port });
    const slug = 'recon-service-fantome';
    const cmd = 'curl http://statut.lab:8088/etat';
    const { ticket } = await call<TerminalSessionTicket>('POST', '/terminal/sessions', { roomSlug: slug });
    const ws = new WebSocket(`ws://127.0.0.1:${config.port}/terminal/ws?ticket=${ticket}`, { headers: { origin: 'http://127.0.0.1:3000' } });
    const msgs: TerminalServerMessage[] = [];
    ws.on('message', (m) => msgs.push(JSON.parse(m.toString()) as TerminalServerMessage));
    const count = (type: string) => msgs.filter((m) => m.type === type).length;
    const run = async (n: number) => {
      ws.send(JSON.stringify({ type: 'input', data: `${cmd}\r` }));
      await expect.poll(() => count('command')).toBe(n);
    };
    const events = async () => (await call<EventView[]>('GET', `/rooms/${slug}/events`)).filter((e) => e.kind === 'unstable_service');
    await expect.poll(() => count('ready')).toBe(1);
    await run(1);
    await new Promise((r) => setTimeout(r, 100));
    expect(await events()).toEqual([]);

    await call('POST', `${STATUT}/start`, {});
    await run(2);
    await expect.poll(() => count('obstacle')).toBe(1);
    await run(3);
    await new Promise((r) => setTimeout(r, 100));
    const found = await events();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ source: 'lab', severity: 'info', detail: { scenario: 'redemarrages' } });
    expect(found[0]!.lessonMd).toContain('Un échec isolé');
    ws.close();
  });
});

describe('rooms Phase 5', () => {
  const slugs = ['recon-service-fantome', 'api-jeton-perime', 'pivot-bastion'];
  const submit = async (slug: string, key: string, answer: string) => {
    const room = await call<RoomDetail>('GET', `/rooms/${slug}`);
    return call<SubmitResult>('POST', `/tasks/${room.tasks.find((t) => t.key === key)!.id}/submit`, { answer });
  };

  it('se résolvent de bout en bout, chaque tâche ayant son corrigé', async () => {
    for (const slug of slugs) {
      const room = await call<RoomDetail>('GET', `/rooms/${slug}`);
      expect(room.tools).toContain('lab');
      expect(room.tasks.map((t) => t.key)).toEqual(Object.keys(STATIC_SOLUTIONS[slug]!));
      let last: SubmitResult | undefined;
      for (const t of room.tasks) {
        expect(t.hasSolution, t.key).toBe(true);
        last = await submit(slug, t.key, STATIC_SOLUTIONS[slug]![t.key]!);
        expect(last.correct, `${slug}/${t.key}`).toBe(true);
      }
      expect(last?.roomCompleted).toBe(true);
    }
  });

  it('les leurres répondent par une leçon', async () => {
    for (const [slug, key, answer] of [
      ['recon-service-fantome', 'port-intermittent', '8081'],
      ['recon-service-fantome', 'code-refus', '28'],
      ['recon-service-fantome', 'duree-coupure', '25'],
      ['recon-service-fantome', 'cause', 'manque de mémoire'],
      ['api-jeton-perime', 'code-http', '403'],
      ['api-jeton-perime', 'date-expiration', '2026-10-31'],
      ['pivot-bastion', 'adresse-coffre', '172.30.67.50'],
      ['pivot-bastion', 'option-tunnel', '-R'],
      ['pivot-bastion', 'durcissement', 'AllowTcpForwarding'],
    ] as const) {
      expect(await submit(slug, key, answer), `${key} ${answer}`).toMatchObject({ correct: false, decoy: true });
    }
  });

  it('les réponses attendues correspondent aux fichiers des cibles', () => {
    const read = (p: string) => readFileSync(join(root, p), 'utf8');
    for (const [slug, key, file] of [
      ['recon-service-fantome', 'constat', 'statut/server.mjs'],
      ['api-jeton-perime', 'renouvellement', 'jetons/server.mjs'],
      ['pivot-bastion', 'inventaire', 'coffre/server.mjs'],
    ] as const) {
      expect(read(`labs/targets/${file}`)).toContain(STATIC_SOLUTIONS[slug]![key]!);
    }
    const spec = loadAllRooms(contentDir).find((r) => r.spec.slug === 'pivot-bastion')!.spec.lab!;
    expect(read('labs/targets/bastion/sshd_config')).toContain(`PermitOpen coffre.interne.lab:8200 ${spec.services[1]!.internal_ip}:8200`);
  });
});
