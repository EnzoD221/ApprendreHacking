import { createServer } from 'node:net';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { findRepoRoot, openDb, type Db } from '@mjh/db';
import { syncContent } from '@mjh/content-sync';
import type { EventView, LabView, TerminalServerMessage, TerminalSessionTicket } from '@mjh/shared';
import { buildApp, CLIENT_HEADER } from './app.ts';
import { loadConfig } from './config.ts';

/**
 * Test OPTIONNEL des labs contre le VRAI Docker (« pnpm lab:up » et « pnpm lab:build » au préalable).
 * Il démarre, joue, réinitialise puis arrête les trois labs. PowerShell :
 *   $env:MJH_DOCKER_IT=1; pnpm vitest run apps/api/src/labs.real.test.ts; Remove-Item Env:MJH_DOCKER_IT
 */
describe.skipIf(process.env['MJH_DOCKER_IT'] !== '1')('labs réels (Docker)', () => {
  let db: Db;
  let app: FastifyInstance;
  let port: number;

  const api = async <T>(method: string, path: string, body?: object): Promise<T> => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { [CLIENT_HEADER]: 'cockpit', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = (await res.json()) as T;
    expect(res.status, `${method} ${path} → ${JSON.stringify(data)}`).toBe(200);
    return data;
  };

  /** Ouvre le terminal du cockpit et renvoie de quoi y taper des commandes. */
  async function shell(roomSlug: string) {
    const { ticket } = await api<TerminalSessionTicket>('POST', '/terminal/sessions', { roomSlug, cols: 200, rows: 40 });
    const ws = new WebSocket(`ws://127.0.0.1:${port}/terminal/ws?ticket=${ticket}`, { headers: { origin: 'http://127.0.0.1:3000' } });
    const msgs: TerminalServerMessage[] = [];
    ws.on('message', (raw) => msgs.push(JSON.parse(raw.toString()) as TerminalServerMessage));
    const output = () => msgs.flatMap((m) => (m.type === 'output' ? [m.data] : [])).join('');
    const commands = () => msgs.flatMap((m) => (m.type === 'command' ? [m] : []));
    const until = async (pred: () => boolean, ms = 60_000) => {
      const end = Date.now() + ms;
      while (!pred()) {
        if (Date.now() > end) throw new Error(`délai dépassé. Sortie :\n${output().slice(-3000)}`);
        await new Promise((r) => setTimeout(r, 40));
      }
    };
    const type = (data: string) => ws.send(JSON.stringify({ type: 'input', data }));
    const run = async (cmd: string, password?: string) => {
      const n = commands().length;
      const from = output().length;
      type(`${cmd}\r`);
      if (password) {
        await until(() => output().slice(from).includes('assword:'));
        type(`${password}\r`);
      }
      await until(() => commands().length > n);
      return { out: output().slice(from), ...commands().at(-1)! };
    };
    await until(() => /\$ $/.test(output()));
    return { run, until, type, output, commands, close: () => ws.close() };
  }

  beforeAll(async () => {
    port = await new Promise<number>((resolve) => {
      const s = createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => resolve(p));
      });
    });
    db = openDb({ path: ':memory:', migrate: true });
    syncContent(db, join(findRepoRoot(), 'content'));
    app = await buildApp({ db, config: { ...loadConfig({ ...process.env, MJH_API_PORT: String(port) }), logLevel: 'silent' } });
    await app.listen({ host: '127.0.0.1', port });
  });
  afterAll(async () => {
    if (app) await api('POST', '/labs/stop-all').catch(() => undefined);
    await app?.close();
    db?.$client.close();
  });
  const kinds = async (slug: string) => (await api<EventView[]>('GET', `/rooms/${slug}/events`)).map((e) => e.kind);

  it('service instable : le port se ferme puis revient, l’obstacle est journalisé', async () => {
    const slug = 'recon-service-fantome';
    expect((await api<LabView>('POST', `/rooms/${slug}/lab/start`, {})).state).toBe('running');
    const sh = await shell(slug);
    const ok = await sh.run('curl -s --retry 20 --retry-delay 2 --retry-connrefused http://statut.lab:8088/incident');
    expect(ok.out).toContain('MJH{un_scan_n_est_pas_une_preuve}');
    const down = await sh.run('while curl -s -m 1 -o /dev/null http://statut.lab:8088/etat; do sleep 1; done; curl -m 3 http://statut.lab:8088/etat');
    expect(down.exitCode).toBe(7);
    await sh.run('curl -m 3 http://statut.lab:8088/etat');
    await expect.poll(() => kinds(slug)).toEqual(['unstable_service']);
    const measure = await sh.run('n=0; until curl -s -m 1 -o /dev/null http://statut.lab:8088/etat; do n=$((n+1)); sleep 1; done; echo "coupure=$n"');
    expect(Number(/coupure=(\d+)/.exec(measure.out.split('\n').slice(1).join('\n'))?.[1])).toBeLessThanOrEqual(17);
    sh.close();
    expect((await api<LabView>('POST', `/rooms/${slug}/lab/stop`)).state).toBe('stopped');
  }, 120_000);

  it('jeton expiré : refus, renouvellement, lecture', async () => {
    const slug = 'api-jeton-perime';
    await api('POST', `/rooms/${slug}/lab/start`, {});
    const brief = (await api<{ briefMd: string }>('GET', `/rooms/${slug}`)).briefMd;
    const sh = await shell(slug);
    await sh.run(`JETON='${/^mjh1\.\S+$/m.exec(brief)![0]}'`);
    const old = await sh.run('curl -s --retry 5 --retry-connrefused -i -H "Authorization: Bearer $JETON" http://stocks.lab:8090/api/stocks');
    expect(old.out).toContain('401 Unauthorized');
    await expect.poll(() => kinds(slug)).toEqual(['expired_credential']);
    await sh.run(
      `NEUF=$(curl -s -X POST http://stocks.lab:8090/jetons/renouveler -H "Authorization: Bearer $JETON" -d '{"ticket": "AUD-2026-131"}' | jq -r .jeton)`,
    );
    expect((await sh.run('curl -s -H "Authorization: Bearer $NEUF" http://stocks.lab:8090/api/stocks')).out).toContain('MJH{un_acces_expire_se_renouvelle}');
    expect((await sh.run(`echo "$NEUF" | cut -d. -f2 | tr '_-' '/+' | base64 -d 2>/dev/null | jq -M '.exp - .iat'`)).out).toMatch(/120\r?\n/);
    sh.close();
    await api('POST', `/rooms/${slug}/lab/stop`);
  }, 90_000);

  it('pivot : coffre injoignable en direct, lisible par le tunnel ; scope suivi sur le bastion ; reset propre', async () => {
    const slug = 'pivot-bastion';
    const pass = 'Bastion-Lab-2026';
    const ssh = '-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -p 2222 audit@bastion.lab';
    await api('POST', `/rooms/${slug}/lab/start`, {});
    const sh = await shell(slug);
    expect((await sh.run('curl -s -m 3 http://172.30.67.40:8200/')).exitCode).not.toBe(0);
    await expect.poll(() => kinds(slug)).toEqual(['pivot_required']);
    expect((await sh.run('getent hosts coffre.interne.lab')).exitCode).not.toBe(0);

    // Session sur le bastion : ses commandes remontent dans le même journal.
    const from = sh.output().length;
    sh.type(`ssh ${ssh}\r`);
    await sh.until(() => sh.output().slice(from).includes('assword:'));
    sh.type(`${pass}\r`);
    await sh.until(() => /audit@bastion[^\n]*\$ $/.test(sh.output()));
    expect((await sh.run('getent hosts coffre.interne.lab')).out).toContain('172.30.67.40');
    expect((await sh.run('ip -br addr')).out).toContain('172.30.67.10');
    expect((await sh.run('nc -z -w 1 172.30.67.50 443')).scopeViolation).toBe(true);
    const n = sh.commands().length;
    sh.type('exit\r');
    await sh.until(() => sh.commands().length > n);

    await sh.run(`ssh -f -N -L 9000:coffre.interne.lab:8200 -L 9001:172.30.67.10:2222 ${ssh}`, pass);
    const inv = await sh.run('curl -s http://127.0.0.1:9000/inventaire');
    expect(inv.out).toContain('MJH{le_bastion_est_un_passage_oblige}');
    expect(inv.out).toContain('"vu_depuis": "172.30.67.10"');
    expect((await sh.run('curl -s -m 3 http://127.0.0.1:9001/')).exitCode).not.toBe(0); // PermitOpen
    await sh.run('pkill -f 9000:coffre');

    const again = await api<LabView>('POST', `/rooms/${slug}/lab/reset`, { scenarios: ['coffre-instable'] });
    expect(again).toMatchObject({ state: 'running' });
    expect(again.scenarios.every((s) => s.active)).toBe(true);
    sh.close();
    expect((await api<LabView>('POST', `/rooms/${slug}/lab/stop`)).state).toBe('stopped');
  }, 120_000);
});
