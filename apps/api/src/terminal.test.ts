import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { findRepoRoot, openDb, type Db } from '@mjh/db';
import { syncContent } from '@mjh/content-sync';
import type {
  CheatsheetView,
  CommandLogView,
  CommandStatView,
  EventView,
  RoomDetail,
  SubmitResult,
  TerminalServerMessage,
  TerminalSessionTicket,
  TerminalStatus,
} from '@mjh/shared';
import { buildApp, CLIENT_HEADER } from './app.ts';
import type { AppConfig } from './config.ts';
import { createDockerClient } from './services/docker.ts';
import { startFakeDocker, type FakeDocker } from './test/fake-docker.ts';
import { STATIC_SOLUTIONS } from './test/solutions.ts';

/**
 * Intégration du terminal : API Fastify réelle (HTTP + WebSocket) ⇄ client Docker réel (node:http)
 * ⇄ faux moteur Docker qui simule l'AttackBox. Aucun conteneur n'est lancé.
 */

const ORIGIN = 'http://127.0.0.1:3000';
let tmp: string;
let db: Db;
let app: FastifyInstance;
let fake: FakeDocker;
let port: number;
let base: string;
let config: AppConfig;

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = (srv.address() as { port: number }).port;
      srv.close(() => resolve(p));
    });
  });
}

const headers = (write = false, json = write): Record<string, string> => ({
  host: `127.0.0.1:${port}`,
  ...(write ? { [CLIENT_HEADER]: 'cockpit' } : {}),
  ...(json ? { 'content-type': 'application/json' } : {}),
});

async function api<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: headers(method !== 'GET', body !== undefined),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: (await res.json()) as T };
}

/** Client WebSocket de test : collecte les messages et attend des conditions. */
function connect(ticket: string, origin: string = ORIGIN) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/terminal/ws?ticket=${encodeURIComponent(ticket)}`, {
    headers: { origin, host: `127.0.0.1:${port}` },
  });
  const messages: TerminalServerMessage[] = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString()) as TerminalServerMessage));
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  const waitFor = async (pred: (all: TerminalServerMessage[]) => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (!pred(messages)) {
      if (Date.now() > end) throw new Error(`délai dépassé ; messages reçus : ${JSON.stringify(messages)}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  const output = () => messages.flatMap((m) => (m.type === 'output' ? [m.data] : [])).join('');
  const send = (m: object) => ws.send(JSON.stringify(m));
  return { ws, messages, closed, waitFor, output, send };
}

async function ticketFor(roomSlug: string | null = 'terminal-premier-contact'): Promise<string> {
  const r = await api<TerminalSessionTicket>('POST', '/terminal/sessions', { roomSlug, cols: 100, rows: 30 });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data.ticket;
}

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'mjh-term-'));
  db = openDb({ path: join(tmp, 'test.db'), migrate: true });
  syncContent(db, join(findRepoRoot(), 'content'));
  fake = await startFakeDocker();
  port = await freePort();
  base = `http://127.0.0.1:${port}`;
  config = {
    host: '127.0.0.1',
    port,
    inContainer: false,
    timeZone: 'Europe/Paris',
    contentDir: join(findRepoRoot(), 'content'),
    logLevel: 'silent',
    docker: { kind: 'tcp', host: '127.0.0.1', port: fake.port },
    attackboxContainer: 'mjh-attackbox',
    webOrigins: [ORIGIN],
    ollamaUrl: null,
  };
  app = await buildApp({ db, config, docker: createDockerClient(config.docker) });
  await app.listen({ host: '127.0.0.1', port });
});

afterAll(async () => {
  await app.close();
  await fake.close();
  db.$client.close();
  rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  const box = fake.containers.get('mjh-attackbox')!;
  box.running = true;
  box.labels = { 'monjeuhack.managed': 'true', 'monjeuhack.role': 'attackbox' };
});

describe('statut de l’AttackBox', () => {
  it('signale une AttackBox prête', async () => {
    const { data } = await api<TerminalStatus>('GET', '/terminal/status');
    expect(data).toMatchObject({ docker: 'ok', attackbox: 'running', container: 'mjh-attackbox', maxSessions: 3 });
  });

  it('distingue arrêtée, absente et étrangère (labels absents)', async () => {
    const box = fake.containers.get('mjh-attackbox')!;
    box.running = false;
    expect((await api<TerminalStatus>('GET', '/terminal/status')).data.attackbox).toBe('stopped');
    box.labels = {};
    box.running = true;
    expect((await api<TerminalStatus>('GET', '/terminal/status')).data.attackbox).toBe('foreign');
    fake.containers.delete('mjh-attackbox');
    try {
      expect((await api<TerminalStatus>('GET', '/terminal/status')).data.attackbox).toBe('missing');
    } finally {
      fake.containers.set('mjh-attackbox', box);
    }
  });

  it('démarre une AttackBox arrêtée, mais refuse de piloter un conteneur étranger', async () => {
    fake.containers.get('mjh-attackbox')!.running = false;
    const started = await api<TerminalStatus>('POST', '/terminal/attackbox/start');
    expect(started.data.attackbox).toBe('running');
    fake.containers.get('mjh-attackbox')!.labels = {};
    const refused = await api<{ error: { code: string } }>('POST', '/terminal/attackbox/start');
    expect(refused.status).toBe(409);
    expect(refused.data.error.code).toBe('attackbox_unavailable');
  });

  it('indique clairement quand Docker est éteint', async () => {
    const docker = { kind: 'tcp' as const, host: '127.0.0.1', port: await freePort() };
    const off = await buildApp({ db, config: { ...config, docker }, docker: createDockerClient(docker) });
    const r = await off.inject({ method: 'GET', url: '/terminal/status', headers: headers() });
    await off.close();
    expect(r.json<TerminalStatus>()).toMatchObject({ docker: 'unavailable', attackbox: 'unknown' });
    expect(r.json<TerminalStatus>().message).toMatch(/Docker Desktop/);
  });
});

describe('sessions et sécurité', () => {
  it("exige l'en-tête anti-CSRF pour créer un ticket", async () => {
    const res = await fetch(`${base}/terminal/sessions`, {
      method: 'POST',
      headers: { host: `127.0.0.1:${port}`, 'content-type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(403);
  });

  it("refuse un ticket quand l'AttackBox est arrêtée", async () => {
    fake.containers.get('mjh-attackbox')!.running = false;
    const r = await api<{ error: { code: string } }>('POST', '/terminal/sessions', {});
    expect(r.status).toBe(409);
  });

  it('refuse le WebSocket depuis une origine étrangère', async () => {
    const ticket = await ticketFor();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/terminal/ws?ticket=${ticket}`, {
      headers: { origin: 'https://evil.example' },
    });
    const status = await new Promise<number>((resolve) => {
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => resolve(101));
    });
    expect(status).toBe(403);
  });

  it('refuse un ticket inconnu, puis un ticket déjà utilisé', async () => {
    const bad = connect('ticket-bidon-0123456789');
    expect(await bad.closed).toBe(4401);
    expect(bad.messages[0]).toMatchObject({ type: 'error' });

    const ticket = await ticketFor();
    const first = connect(ticket);
    await first.waitFor((m) => m.some((x) => x.type === 'ready'));
    const second = connect(ticket);
    expect(await second.closed).toBe(4401);
    first.ws.close();
    await first.closed;
  });

  it('limite le nombre de terminaux simultanés', async () => {
    const sessions = [];
    for (let i = 0; i < 3; i++) {
      const s = connect(await ticketFor());
      await s.waitFor((m) => m.some((x) => x.type === 'ready'));
      sessions.push(s);
    }
    const r = await api<{ error: { code: string } }>('POST', '/terminal/sessions', {});
    expect(r.status).toBe(429);
    for (const s of sessions) s.ws.close();
    await Promise.all(sessions.map((s) => s.closed));
    await new Promise((r) => setTimeout(r, 50));
    expect((await api<TerminalStatus>('GET', '/terminal/status')).data.activeSessions).toBe(0);
  });
});

describe('shell interactif', () => {
  it('relaie entrée/sortie, journalise les commandes et transmet le redimensionnement', async () => {
    const t = connect(await ticketFor());
    await t.waitFor((m) => m.some((x) => x.type === 'ready'));
    await t.waitFor(() => t.output().includes('operator@attackbox'));

    t.send({ type: 'resize', cols: 132, rows: 40 });
    t.send({ type: 'input', data: 'whoami\r' });
    await t.waitFor((m) => m.some((x) => x.type === 'command' && x.command === 'whoami'));
    expect(t.output()).toContain('operator\r\n');
    expect(t.output()).not.toContain('\x1b]6973;'); // le marqueur ne doit jamais atteindre le navigateur

    const exec = [...fake.execs.values()].at(-1)!;
    expect(exec.user).toBe('operator');
    expect(exec.env).toContain('MJH_ROOM=terminal-premier-contact');
    expect(exec.size).toEqual({ cols: 132, rows: 40 });

    t.send({ type: 'input', data: 'commande-inconnue\r' });
    await t.waitFor((m) => m.some((x) => x.type === 'command' && x.command === 'commande-inconnue'));
    const unknown = t.messages.find((x) => x.type === 'command' && x.command === 'commande-inconnue');
    expect(unknown).toMatchObject({ exitCode: 127, scopeViolation: false });

    t.send({ type: 'ping' });
    await t.waitFor((m) => m.some((x) => x.type === 'pong'));

    t.send({ type: 'input', data: 'exit\r' });
    await t.waitFor((m) => m.some((x) => x.type === 'exit'));
    expect(await t.closed).toBe(1000);

    const history = await api<CommandLogView[]>('GET', '/terminal/history?room=terminal-premier-contact');
    expect(history.data.map((h) => h.command)).toEqual(['commande-inconnue', 'whoami']);
    expect(history.data[1]).toMatchObject({ program: 'whoami', exitCode: 0, roomSlug: 'terminal-premier-contact' });
  });

  it('crée un incident « scope_violation » quand une commande vise une cible interdite', async () => {
    const t = connect(await ticketFor());
    await t.waitFor((m) => m.some((x) => x.type === 'ready'));
    t.send({ type: 'input', data: 'nmap -sT 172.30.66.20\r' });
    t.send({ type: 'input', data: 'nmap -sT 172.30.66.0/24\r' });
    await t.waitFor((m) => m.filter((x) => x.type === 'command').length === 2);
    const cmds = t.messages.filter((x) => x.type === 'command');
    expect(cmds.map((c) => c.type === 'command' && c.scopeViolation)).toEqual([false, true]);
    t.ws.close();
    await t.closed;

    const events = await api<EventView[]>('GET', '/rooms/terminal-premier-contact/events');
    const v = events.data.find((e) => e.kind === 'scope_violation');
    expect(v).toMatchObject({ severity: 'critical', source: 'terminal' });
    expect(v?.detail).toMatchObject({ command: 'nmap -sT 172.30.66.0/24' });
  });

  it('ignore les messages invalides sans couper la session', async () => {
    const t = connect(await ticketFor(null));
    await t.waitFor((m) => m.some((x) => x.type === 'ready'));
    t.ws.send('pas du json');
    t.send({ type: 'resize', cols: 1, rows: 1 });
    await t.waitFor((m) => m.filter((x) => x.type === 'error').length === 2);
    t.send({ type: 'input', data: 'pwd\r' });
    await t.waitFor(() => t.output().includes('/home/operator'));
    t.ws.close();
    await t.closed;
  });
});

describe('room « Premier contact » (contenu Phase 2)', () => {
  const submit = async (room: RoomDetail, key: string, answer: string) => {
    const id = room.tasks.find((x) => x.key === key)!.id;
    return (await api<SubmitResult>('POST', `/tasks/${id}/submit`, { answer })).data;
  };

  it('résout la room « Premier contact » de bout en bout (leurres compris)', async () => {
    const room = (await api<RoomDetail>('GET', '/rooms/terminal-premier-contact')).data;
    const root = await submit(room, 'qui-suis-je', 'root');
    expect(root.decoy).toBe(true);
    const naive = await submit(room, 'ip-bruyante', '192.0.2.14');
    expect(naive).toMatchObject({ correct: false, decoy: true });
    let last: SubmitResult | null = null;
    for (const [key, answer] of Object.entries(STATIC_SOLUTIONS['terminal-premier-contact']!)) {
      last = await submit(room, key, answer);
      expect(last.correct, key).toBe(true);
    }
    expect(last?.roomCompleted).toBe(true);
    const events = (await api<{ kind: string }[]>('GET', '/rooms/terminal-premier-contact/events')).data;
    expect(events.filter((e) => e.kind === 'decoy_flag')).toHaveLength(2);
  });

});

describe('commandes apprises et cheat-sheets', () => {
  it('agrège les binaires utilisés et les relie aux cheat-sheets', async () => {
    const stats = await api<CommandStatView[]>('GET', '/terminal/stats');
    expect(stats.data.find((s) => s.program === 'nmap')?.count).toBe(2);

    const sheets = await api<CheatsheetView[]>('GET', '/cheatsheets');
    expect(sheets.data.length).toBeGreaterThanOrEqual(8);
    expect(sheets.data.find((s) => s.id === 'nmap')?.usedCount).toBe(2);
    expect(sheets.data.find((s) => s.id === 'linux-base')?.usedCount).toBeGreaterThanOrEqual(2); // whoami + pwd

    const one = await api<CheatsheetView>('GET', '/cheatsheets/curl');
    expect(one.data.entries.length).toBeGreaterThan(3);
    expect((await api('GET', '/cheatsheets/inexistante')).status).toBe(404);
  });

  it("efface l'historique sur demande", async () => {
    const del = await api<{ deleted: number }>('DELETE', '/terminal/history');
    expect(del.data.deleted).toBeGreaterThan(0);
    expect((await api<CommandLogView[]>('GET', '/terminal/history')).data).toEqual([]);
  });
});
