import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { findRepoRoot, openDb, type Db } from '@mjh/db';
import { syncContent } from '@mjh/content-sync';
import type { CommandLogView, TerminalServerMessage, TerminalSessionTicket, TerminalStatus } from '@mjh/shared';
import { buildApp, CLIENT_HEADER } from './app.ts';
import { loadConfig, type AppConfig } from './config.ts';

/**
 * Test OPTIONNEL contre le VRAI Docker et la vraie AttackBox (« pnpm lab:up » au préalable).
 * Activation (PowerShell) :  $env:MJH_DOCKER_IT=1; pnpm test ; Remove-Item Env:MJH_DOCKER_IT
 */
const enabled = process.env['MJH_DOCKER_IT'] === '1';

describe.skipIf(!enabled)('AttackBox réelle (Docker)', () => {
  let tmp: string;
  let db: Db;
  let app: FastifyInstance;
  let port: number;

  beforeAll(async () => {
    port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    tmp = mkdtempSync(join(tmpdir(), 'mjh-real-'));
    db = openDb({ path: join(tmp, 'real.db'), migrate: true });
    syncContent(db, join(findRepoRoot(), 'content'));
    const config: AppConfig = { ...loadConfig({ ...process.env, MJH_API_PORT: String(port) }), logLevel: 'silent' };
    app = await buildApp({ db, config });
    await app.listen({ host: '127.0.0.1', port });
  });

  afterAll(async () => {
    await app?.close();
    db?.$client.close();
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  it('ouvre un shell non-root, journalise les commandes et détecte la sortie de scope', async () => {
    const h = { host: `127.0.0.1:${port}` };
    const status = (await (await fetch(`http://127.0.0.1:${port}/terminal/status`, { headers: h })).json()) as TerminalStatus;
    expect(status, status.message).toMatchObject({ docker: 'ok', attackbox: 'running' });

    const res = await fetch(`http://127.0.0.1:${port}/terminal/sessions`, {
      method: 'POST',
      headers: { ...h, [CLIENT_HEADER]: 'cockpit', 'content-type': 'application/json' },
      body: JSON.stringify({ roomSlug: 'terminal-premier-contact', cols: 120, rows: 30 }),
    });
    const { ticket } = (await res.json()) as TerminalSessionTicket;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/terminal/ws?ticket=${ticket}`, { headers: { origin: 'http://127.0.0.1:3000' } });
    const msgs: TerminalServerMessage[] = [];
    ws.on('message', (raw) => msgs.push(JSON.parse(raw.toString()) as TerminalServerMessage));
    const out = () => msgs.flatMap((m) => (m.type === 'output' ? [m.data] : [])).join('');
    const commands = () => msgs.flatMap((m) => (m.type === 'command' ? [m] : []));
    const waitFor = async (pred: () => boolean, ms = 30_000) => {
      const end = Date.now() + ms;
      while (!pred()) {
        if (Date.now() > end) throw new Error(`délai dépassé. Sortie :\n${out()}`);
        await new Promise((r) => setTimeout(r, 50));
      }
    };
    const run = async (cmd: string) => {
      const n = commands().length;
      ws.send(JSON.stringify({ type: 'input', data: `${cmd}\r` }));
      await waitFor(() => commands().length > n);
      return commands().at(-1)!;
    };

    await waitFor(() => msgs.some((m) => m.type === 'ready'));
    await waitFor(() => /\$ $/.test(out()));
    expect(await run('whoami')).toMatchObject({ command: 'whoami', exitCode: 0 });
    expect(out()).toContain('operator');
    await run('ls -a ~/mission');
    expect(out()).toContain('.ticket-0042.txt');
    expect(await run('nmap -sT -p 8080 172.30.66.20')).toMatchObject({ scopeViolation: false });
    expect(out()).toMatch(/8080\/tcp\s+open/);
    expect(await run('ping -c 1 -W 1 172.30.66.1')).toMatchObject({ scopeViolation: true });
    expect(out()).not.toContain('\x1b]6973;');

    ws.close();
    const hist = (await (await fetch(`http://127.0.0.1:${port}/terminal/history`, { headers: h })).json()) as CommandLogView[];
    expect(hist.map((c) => c.program)).toEqual(['ping', 'nmap', 'ls', 'whoami']);
  }, 60_000);
});
