import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findRepoRoot, openDb, type Db } from '@mjh/db';
import { syncContent } from '@mjh/content-sync';
import type {
  EventView,
  IntruderResult,
  PcapCaptureView,
  PcapPacketDetail,
  PcapPacketsResult,
  PcapStatsView,
  PcapStreamView,
  ProxyExchangeView,
  ProxyHistoryItem,
  ProxyTargetView,
  ReportFindingView,
  ReportSummaryView,
  ReportView,
  RoomDetail,
  SastFindingView,
  SastScanView,
  SiemSearchResult,
  SiemSourceView,
  SubmitResult,
} from '@mjh/shared';
import { buildApp, CLIENT_HEADER } from './app.ts';
import type { AppConfig } from './config.ts';
import { SHOP_DEMO, SQLI_VECTOR, STATIC_SOLUTIONS } from './test/solutions.ts';

/**
 * Intégration Phase 3 : proxy (navigateur, Repeater, Intruder), SIEM, PCAP, SAST et rapports,
 * contre l'API réelle (fastify.inject) et une base node:sqlite migrée sur disque.
 */

const contentDir = join(findRepoRoot(), 'content');
const config: AppConfig = {
  host: '127.0.0.1',
  port: 4000,
  inContainer: false,
  timeZone: 'Europe/Paris',
  contentDir,
  logLevel: 'silent',
  docker: { kind: 'tcp', host: '127.0.0.1', port: 1 },
  attackboxContainer: 'mjh-attackbox',
  webOrigins: ['http://127.0.0.1:3000'],
  ollamaUrl: null,
};

let tmp: string;
let db: Db;
let app: FastifyInstance;
const H = { host: '127.0.0.1:4000' };
const W = { ...H, [CLIENT_HEADER]: 'cockpit' };

async function call<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: object,
  status = 200,
): Promise<T> {
  const r = await app.inject({
    method,
    url,
    headers: method === 'GET' ? H : W,
    ...(payload ? { payload } : {}),
  });
  expect(r.statusCode, `${method} ${url} → ${r.body}`).toBe(status);
  return r.json<T>();
}
const get = <T>(url: string) => call<T>('GET', url);
const post = <T>(url: string, payload: object = {}, status = 200) =>
  call<T>('POST', url, payload, status);
const put = <T>(url: string, payload: object, status = 200) => call<T>('PUT', url, payload, status);

async function submit(slug: string, key: string, answer: string): Promise<SubmitResult> {
  const room = await get<RoomDetail>(`/rooms/${slug}`);
  const task = room.tasks.find((t) => t.key === key);
  if (!task) throw new Error(`tâche ${key} absente`);
  return post<SubmitResult>(`/tasks/${task.id}/submit`, { answer });
}

const SHOP = '/rooms/web-api-shoplite';
const raw = (lines: string[], body = '') => `${lines.join('\n')}\n\n${body}`;
const sendShop = (r: string, source: 'browser' | 'repeater' = 'repeater') =>
  post<ProxyExchangeView>(`${SHOP}/proxy/send`, { raw: r, source });

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'mjh-p3-'));
  db = openDb({ path: join(tmp, 'test.db'), migrate: true });
  syncContent(db, contentDir);
  app = await buildApp({ db, config, clock: () => new Date('2026-12-21T10:00:00Z') });
});

afterAll(async () => {
  await app.close();
  db.$client.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('base node:sqlite : migration 0003 et contraintes', () => {
  it('crée les tables Phase 3 et la colonne datasets_json', () => {
    const tables = db.$client
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toEqual(expect.arrayContaining(['proxy_history', 'reports', 'report_findings']));
    const cols = db.$client
      .prepare('PRAGMA table_info(rooms)')
      .all()
      .map((r) => (r as { name: string }).name);
    expect(cols).toContain('datasets_json');
  });

  it('refuse les valeurs hors contraintes CHECK', () => {
    const roomId = (
      db.$client.prepare("SELECT id FROM rooms WHERE slug = 'web-api-shoplite'").get() as {
        id: number;
      }
    ).id;
    expect(() =>
      db.$client
        .prepare(
          "INSERT INTO proxy_history (profile_id, room_id, source, method, host, target, request_raw, status) VALUES (1, ?, 'curl', 'GET', 'x', '/', 'GET / HTTP/1.1', 200)",
        )
        .run(roomId),
    ).toThrow(/CHECK/);
    const reportId = Number(
      db.$client
        .prepare("INSERT INTO reports (profile_id, title) VALUES (1, 'test contraintes')")
        .run().lastInsertRowid,
    );
    expect(() =>
      db.$client
        .prepare(
          "INSERT INTO report_findings (report_id, position, title, cvss_vector, cvss_score, severity) VALUES (?, 1, 't', 'CVSS:3.1/AV:N', 5, 'Medium')",
        )
        .run(reportId),
    ).toThrow(/CHECK/);
    expect(() =>
      db.$client
        .prepare(
          "INSERT INTO report_findings (report_id, position, title, cvss_vector, cvss_score, severity) VALUES (?, 1, 't', 'CVSS:4.0/AV:N', 11, 'Critical')",
        )
        .run(reportId),
    ).toThrow(/CHECK/);
    // Suppression en cascade des findings avec le rapport.
    db.$client
      .prepare(
        "INSERT INTO report_findings (report_id, position, title, cvss_vector, cvss_score, severity) VALUES (?, 1, 't', 'CVSS:4.0/AV:N', 5, 'Medium')",
      )
      .run(reportId);
    db.$client.prepare('DELETE FROM reports WHERE id = ?').run(reportId);
    expect(
      db.$client
        .prepare('SELECT COUNT(*) AS n FROM report_findings WHERE report_id = ?')
        .get(reportId),
    ).toEqual({ n: 0 });
  });

  it('un seul rapport par room (index unique partiel)', () => {
    const roomId = (
      db.$client.prepare("SELECT id FROM rooms WHERE slug = 'soc-nuit-agitee'").get() as {
        id: number;
      }
    ).id;
    const ins = db.$client.prepare(
      "INSERT INTO reports (profile_id, room_id, title) VALUES (1, ?, 'r')",
    );
    ins.run(roomId);
    expect(() => ins.run(roomId)).toThrow(/UNIQUE/);
    db.$client.prepare('DELETE FROM reports WHERE room_id = ?').run(roomId);
  });
});

describe('rooms Phase 3', () => {
  it('expose les jeux de données et les nouveaux outils', async () => {
    const soc = await get<RoomDetail>('/rooms/soc-nuit-agitee');
    expect(soc.tools).toEqual(['siem', 'pcap']);
    expect(soc.datasets.pcap).toEqual(['pcap/srv-fichiers-02.pcap']);
    const waf = await get<RoomDetail>('/rooms/web-waf-capricieux');
    expect(waf.tools).toEqual(['web_console', 'http_proxy']);
    for (const slug of ['web-api-shoplite', 'soc-nuit-agitee', 'sast-revue-express']) {
      const room = await get<RoomDetail>(`/rooms/${slug}`);
      for (const t of room.tasks) expect(t.hasSolution, `${slug}/${t.key}`).toBe(true);
    }
  });
});

describe('proxy HTTP', () => {
  let cookie = '';

  it('liste les cibles simulées de la room', async () => {
    const targets = await get<ProxyTargetView[]>(`${SHOP}/proxy/targets`);
    expect(targets).toEqual([
      expect.objectContaining({ host: 'shop.lab', baseUrl: 'https://shop.lab' }),
    ]);
  });

  it('navigateur : connexion, cookie de session, historique', async () => {
    const login = await sendShop(
      raw(
        [
          'POST /login HTTP/1.1',
          'Host: shop.lab',
          'Content-Type: application/x-www-form-urlencoded',
        ],
        `email=${encodeURIComponent(SHOP_DEMO.email)}&password=${encodeURIComponent(SHOP_DEMO.password)}`,
      ),
      'browser',
    );
    expect(login.response.status).toBe(302);
    const setCookie =
      login.response.headers.find(([k]) => k.toLowerCase() === 'set-cookie')?.[1] ?? '';
    expect(setCookie).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    cookie = setCookie.split(';')[0]!;

    const order = await sendShop(
      raw(['GET /api/v1/orders/1042 HTTP/1.1', 'Host: shop.lab', `Cookie: ${cookie}`]),
      'browser',
    );
    expect(order.response.status).toBe(200);
    expect(JSON.parse(order.response.body)).toMatchObject({
      id: 1042,
      customer: { name: 'Camille Martin' },
    });

    const history = await get<ProxyHistoryItem[]>(`${SHOP}/proxy/history`);
    expect(history[0]).toMatchObject({
      method: 'GET',
      target: '/api/v1/orders/1042',
      status: 200,
      source: 'browser',
    });
    const detail = await get<ProxyExchangeView>(`${SHOP}/proxy/history/${history[0]!.id}`);
    expect(detail.request).toContain('Cookie: session=');
    expect(detail.response.body).toContain('Camille Martin');
  });

  it('Repeater : IDOR sur la commande voisine, 401 sans cookie', async () => {
    const r = await sendShop(
      raw(['GET /api/v1/orders/1041 HTTP/1.1', 'Host: shop.lab', `Cookie: ${cookie}`]),
    );
    expect(JSON.parse(r.response.body).customer.name).toBe('Mathilde Garnier');
    const anon = await sendShop(raw(['GET /api/v1/orders/1041 HTTP/1.1', 'Host: shop.lab']));
    expect(anon.response.status).toBe(401);
  });

  it('Intruder : énumération 1000-1099, la commande frauduleuse se détache', async () => {
    const payloads = Array.from({ length: 100 }, (_, i) => String(1000 + i));
    const res = await post<IntruderResult>(`${SHOP}/proxy/intruder`, {
      template: raw(['GET /api/v1/orders/§1042§ HTTP/1.1', 'Host: shop.lab', `Cookie: ${cookie}`]),
      mode: 'sniper',
      payloads,
      grep: 'internal_note',
    });
    expect(res.total).toBe(100);
    const statuses = new Set(res.rows.map((r) => r.status));
    expect(statuses).toEqual(new Set([200, 404]));
    const longest = [...res.rows].sort((a, b) => b.length - a.length)[0]!;
    expect(longest.payload).toBe('1077');
    expect(res.rows.filter((r) => r.grepMatch).map((r) => r.payload)).toEqual(['1077']);

    const replay = await post<ProxyExchangeView>(`${SHOP}/proxy/intruder/replay`, {
      template: raw(['GET /api/v1/orders/§1042§ HTTP/1.1', 'Host: shop.lab', `Cookie: ${cookie}`]),
      mode: 'sniper',
      payload: '1077',
      position: 0,
    });
    const flag = /MJH\{[^}]+\}/.exec(replay.response.body)?.[0];
    expect(flag).toBeDefined();
    expect((await submit('web-api-shoplite', 'intruder-fraude', flag!)).correct).toBe(true);
  });

  it('Intruder : refuse une attaque au-delà de la limite et les gabarits sans position', async () => {
    const big = Array.from({ length: 301 }, (_, i) => String(i));
    const r1 = await app.inject({
      method: 'POST',
      url: `${SHOP}/proxy/intruder`,
      headers: W,
      payload: {
        template: raw(['GET /§1§ HTTP/1.1', 'Host: shop.lab']),
        mode: 'sniper',
        payloads: big,
      },
    });
    expect(r1.statusCode).toBe(400);
    const r2 = await app.inject({
      method: 'POST',
      url: `${SHOP}/proxy/intruder`,
      headers: W,
      payload: {
        template: raw(['GET / HTTP/1.1', 'Host: shop.lab']),
        mode: 'sniper',
        payloads: ['a'],
      },
    });
    expect(r2.statusCode).toBe(400);
    expect(r2.json()).toMatchObject({ error: { code: 'bad_request' } });
  });

  it('interception : prix modifié accepté par le serveur (CWE-602)', async () => {
    const normal = await sendShop(
      raw(
        [
          'POST /checkout HTTP/1.1',
          'Host: shop.lab',
          `Cookie: ${cookie}`,
          'Content-Type: application/x-www-form-urlencoded',
        ],
        'product_id=1&unit_price=49.90&qty=1',
      ),
      'browser',
    );
    expect(normal.response.status).toBe(201);
    expect(normal.response.body).not.toMatch(/MJH\{/);
    const zero = await sendShop(
      raw(
        ['POST /checkout HTTP/1.1', 'Host: shop.lab', `Cookie: ${cookie}`],
        'product_id=1&unit_price=0&qty=1',
      ),
    );
    expect(zero.response.status).toBe(400);
    const tampered = await sendShop(
      raw(
        [
          'POST /checkout HTTP/1.1',
          'Host: shop.lab',
          `Cookie: ${cookie}`,
          'Content-Type: application/x-www-form-urlencoded',
        ],
        'product_id=1&unit_price=0.01&qty=1',
      ),
      'browser',
    );
    const flag = /MJH\{[^}]+\}/.exec(tampered.response.body)?.[0];
    expect(flag).toBeDefined();
    expect((await submit('web-api-shoplite', 'prix-client', flag!)).correct).toBe(true);
  });

  it('hors périmètre : bloqué et journalisé ; hôte inconnu : injoignable', async () => {
    const out = await sendShop(raw(['GET / HTTP/1.1', 'Host: pay.shop.lab']));
    expect(out.response).toMatchObject({ status: 0, statusText: 'Hors périmètre' });
    const events = await get<EventView[]>(`${SHOP}/events`);
    expect(events[0]).toMatchObject({ kind: 'scope_violation', source: 'proxy' });
    const unknown = await sendShop(raw(['GET / HTTP/1.1', 'Host: example.com']));
    expect(unknown.response).toMatchObject({ status: 0, statusText: 'Hôte injoignable' });
    const bad = await app.inject({
      method: 'POST',
      url: `${SHOP}/proxy/send`,
      headers: W,
      payload: { raw: 'pas une requête' },
    });
    expect(bad.statusCode).toBe(400);
    const noHost = await app.inject({
      method: 'POST',
      url: `${SHOP}/proxy/send`,
      headers: W,
      payload: { raw: 'GET / HTTP/1.1\n\n' },
    });
    expect(noHost.json()).toMatchObject({ error: { message: expect.stringContaining('Host') } });
  });

  it('room WAF : le proxy atteint InvoiceHub et journalise les blocages ShieldGate', async () => {
    const r = await post<ProxyExchangeView>('/rooms/web-waf-capricieux/proxy/send', {
      raw: raw(['GET /download?file=../x HTTP/1.1', 'Host: 10.10.20.9:8443']),
    });
    expect(r.response.status).toBe(403);
    const events = await get<EventView[]>('/rooms/web-waf-capricieux/events');
    expect(events[0]).toMatchObject({ kind: 'waf_block', source: 'shieldgate' });
  });

  it('termine la room ShopLite', async () => {
    let last: SubmitResult | null = null;
    for (const [key, answer] of Object.entries(STATIC_SOLUTIONS['web-api-shoplite']!)) {
      last = await submit('web-api-shoplite', key, answer);
      expect(last.correct, key).toBe(true);
    }
    expect(last?.roomCompleted).toBe(true);
  });

  it("vide l'historique de la room", async () => {
    const r = await call<{ deleted: number }>('DELETE', `${SHOP}/proxy/history`);
    expect(r.deleted).toBeGreaterThan(3);
    expect(await get<ProxyHistoryItem[]>(`${SHOP}/proxy/history`)).toEqual([]);
  });
});

describe('SIEM', () => {
  const S = '/rooms/soc-nuit-agitee/siem';

  it('indexe les deux sources', async () => {
    const sources = await get<SiemSourceView[]>(`${S}/sources`);
    expect(sources.map((s) => s.name)).toEqual(['vpn-auth.jsonl', 'windows-security.jsonl']);
    expect(sources[0]!.fields).toEqual(
      expect.arrayContaining(['source.ip', 'user.name', 'event.outcome']),
    );
  });

  it('stats + dc() démasquent la pulvérisation (et le faux positif)', async () => {
    const r = await post<SiemSearchResult>(`${S}/search`, {
      query:
        'event.outcome:failure | stats count, dc(user.name) by source.ip | sort -count | head 2',
      source: 'vpn-auth.jsonl',
    });
    expect(r.table?.columns).toEqual(['source.ip', 'count', 'dc(user.name)']);
    expect(r.table?.rows).toEqual([
      ['203.0.113.250', 160, 1],
      ['198.51.100.23', 134, 45],
    ]);
    expect(r.histogram.length).toBeGreaterThan(5);
    expect(r.fieldStats.find((f) => f.field === 'user.name')).toBeDefined();
  });

  it('corrèle VPN et Windows', async () => {
    const vpn = await post<SiemSearchResult>(`${S}/search`, {
      query: 'source.ip:198.51.100.23 AND event.outcome:success',
    });
    expect(vpn.total).toBe(1);
    expect(vpn.events[0]!.fields).toMatchObject({
      'user.name': 'j.moreau',
      'vpn.assigned_ip': '10.8.0.57',
    });
    const rdp = await post<SiemSearchResult>(`${S}/search`, {
      query: 'source.ip:10.8.0.57 AND event.code:4624 | table host.name, winlog.logon.type',
    });
    expect(rdp.table?.rows).toEqual([['SRV-FICHIERS-02', 10]]);
    const sevenZip = await post<SiemSearchResult>(`${S}/search`, {
      query: 'process.command_line:*7z* NOT user.name:SYSTEM',
    });
    expect(sevenZip.total).toBe(2); // compression puis envoi PowerShell
    expect(sevenZip.events.map((e) => e.fields['process.executable'])).toEqual([
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      'C:\\Program Files\\7-Zip\\7z.exe',
    ]);
  });

  it('filtre par plage de dates et signale les erreurs de syntaxe en 400', async () => {
    const r = await post<SiemSearchResult>(`${S}/search`, {
      query: 'event.outcome:success',
      from: '2026-12-14T23:41:00Z',
      to: '2026-12-14T23:42:00Z',
      source: 'vpn-auth.jsonl',
    });
    expect(r.events.map((e) => e.fields['user.name'])).toContain('j.moreau');
    const bad = await app.inject({
      method: 'POST',
      url: `${S}/search`,
      headers: W,
      payload: { query: 'user.name:"jean' },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.message).toMatch(/Guillemet/);
  });

  it('les autres rooms n’ont pas de source SIEM', async () => {
    expect(await get<SiemSourceView[]>('/rooms/recon-bruit-de-fond/siem/sources')).toEqual([]);
  });
});

describe('analyseur PCAP', () => {
  const P = '/rooms/soc-nuit-agitee/pcap';
  const CAP = `${P}/srv-fichiers-02.pcap`;

  it('liste la capture', async () => {
    const caps = await get<PcapCaptureView[]>(P);
    expect(caps).toEqual([
      expect.objectContaining({ name: 'srv-fichiers-02.pcap', linkType: 'Ethernet', packets: 396 }),
    ]);
  });

  it('filtre façon Wireshark', async () => {
    const txt = await post<PcapPacketsResult>(`${CAP}/packets`, {
      filter: 'dns.qry.type == TXT && dns.flags.response == 0',
    });
    expect(txt.matched).toBe(120);
    expect(txt.packets[0]!.info).toContain('cdn-sync-update.lab');
    const cidr = await post<PcapPacketsResult>(`${CAP}/packets`, {
      filter: 'ip.dst == 198.51.100.0/24 and tcp',
    });
    expect(cidr.matched).toBeGreaterThan(3);
    const bad = await app.inject({
      method: 'POST',
      url: `${CAP}/packets`,
      headers: W,
      payload: { filter: 'ip.addr ==' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('détail d’un paquet, flux TCP et statistiques', async () => {
    const post1 = await post<PcapPacketsResult>(`${CAP}/packets`, {
      filter: 'http.request.method == "POST"',
    });
    expect(post1.matched).toBe(1);
    const pkt = post1.packets[0]!;
    const detail = await get<PcapPacketDetail>(`${CAP}/packets/${pkt.no}`);
    expect(detail.layers.map((l) => l.name)).toEqual(
      expect.arrayContaining([
        'Ethernet II',
        'Internet Protocol Version 4',
        'Transmission Control Protocol',
        'Hypertext Transfer Protocol',
      ]),
    );
    expect(Buffer.from(detail.bytesBase64, 'base64').length).toBe(pkt.length);
    const stream = await get<PcapStreamView>(`${CAP}/streams/${pkt.stream}`);
    expect(stream.client).toBe('10.20.4.15:51337');
    expect(stream.segments[0]!.text).toContain('filename="paie_2026_T4.7z"');
    expect(stream.segments.at(-1)!.text).toContain('"stored"');
    const stats = await get<PcapStatsView>(`${CAP}/stats`);
    expect(stats.httpRequests).toEqual([
      expect.objectContaining({
        method: 'POST',
        host: 'files.cdn-sync-update.lab',
        uri: '/upload',
      }),
    ]);
    expect(stats.dnsQueries.filter((d) => d.name.endsWith('.t.cdn-sync-update.lab'))).toHaveLength(
      120,
    );
    const missing = await app.inject({ method: 'GET', url: `${P}/inconnu.pcap/stats`, headers: H });
    expect(missing.statusCode).toBe(404);
  });

  it('termine la room SOC (leurre compris)', async () => {
    const decoy = await submit('soc-nuit-agitee', 'ip-pulverisation', '203.0.113.250');
    expect(decoy).toMatchObject({ correct: false, decoy: true });
    let last: SubmitResult | null = null;
    for (const [key, answer] of Object.entries(STATIC_SOLUTIONS['soc-nuit-agitee']!)) {
      last = await submit('soc-nuit-agitee', key, answer);
      expect(last.correct, key).toBe(true);
    }
    expect(last?.roomCompleted).toBe(true);
  });
});

describe('revue SAST et rapports CVSS 4.0', () => {
  const R = '/rooms/sast-revue-express';
  let sqli: SastFindingView;

  it('analyse le code de la room (vrais et faux positifs)', async () => {
    const scan = await get<SastScanView>(`${R}/sast`);
    expect(scan.files.map((f) => f.name)).toEqual(['app.py', 'notifier.js', 'settings_example.py']);
    const sql = scan.findings.filter((f) => f.ruleId === 'MJH-SQLI-001');
    expect(sql.map((f) => [f.line, f.confidence])).toEqual([
      [24, 'high'],
      [38, 'low'],
    ]);
    sqli = sql[0]!;
    expect(sqli.message).toContain('matricule');
    expect(scan.findings.some((f) => f.ruleId === 'MJH-PATH-001')).toBe(false); // secure_filename
    const code = await get<{ content: string }>(`${R}/sast/files/app.py`);
    expect(code.content.split('\n')[23]).toContain('cur.execute(f"');
  });

  it('enregistre le tri (vrai / faux positif)', async () => {
    const scan = await get<SastScanView>(`${R}/sast`);
    const fp = scan.findings.find((f) => f.line === 38)!;
    await put(`${R}/sast/triage`, {
      findingId: fp.id,
      status: 'fp',
      note: 'Constante TABLE_AUDIT',
    });
    const after = await get<SastScanView>(`${R}/sast`);
    expect(after.findings.find((f) => f.id === fp.id)).toMatchObject({
      triage: 'fp',
      note: 'Constante TABLE_AUDIT',
    });
    const bad = await app.inject({
      method: 'PUT',
      url: `${R}/sast/triage`,
      headers: W,
      payload: { findingId: 'abcdefabcdef', status: 'tp' },
    });
    expect(bad.statusCode).toBe(404);
  });

  it('analyse un extrait collé (sans exécution)', async () => {
    const r = await post<SastScanView>('/sast/scan', {
      filename: 'snippet.py',
      code: 'import os\nfrom flask import request\nx = request.args.get("x")\nos.system("ls " + x)\n',
    });
    expect(r.findings).toEqual([
      expect.objectContaining({ ruleId: 'MJH-CMDI-001', line: 4, confidence: 'high' }),
    ]);
    const bad = await app.inject({
      method: 'POST',
      url: '/sast/scan',
      headers: W,
      payload: { filename: '../etc/passwd', code: 'x' },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('rapport de room : création, finding depuis le SAST, CVSS recalculé côté serveur', async () => {
    const report = await get<ReportView>(`${R}/report`);
    expect(report.title).toBe('Rapport — Revue de code avant mise en prod');
    expect(report.scopeMd).toContain('portail-conges');
    expect((await get<ReportView>(`${R}/report`)).id).toBe(report.id); // idempotent

    const draft = await post<ReportFindingView>(`${R}/report/from-sast`, { findingId: sqli.id });
    expect(draft).toMatchObject({
      cwe: 'CWE-89',
      asset: 'app.py:24',
      cvssScore: 0,
      severity: 'None',
    });

    // Validation dynamique : refusée tant que le finding n'est pas noté.
    expect((await submit('sast-revue-express', 'rapport-sqli', SQLI_VECTOR)).correct).toBe(false);

    const bad = await app.inject({
      method: 'PUT',
      url: `/reports/${report.id}/findings/${draft.id}`,
      headers: W,
      payload: { ...draft, cvssVector: 'CVSS:3.1/AV:N' },
    });
    expect(bad.statusCode).toBe(400);

    const updated = await put<ReportFindingView>(`/reports/${report.id}/findings/${draft.id}`, {
      ...draft,
      title: 'Injection SQL sur /api/demandes (paramètre matricule)',
      // Ordre non canonique : l'API normalise le vecteur.
      cvssVector: 'CVSS:4.0/VC:H/VI:H/VA:N/SC:N/SI:N/SA:N/AV:N/AC:L/AT:N/PR:N/UI:N',
      stepsMd: "GET /api/demandes?matricule=' OR '1'='1",
    });
    expect(updated).toMatchObject({
      cvssVector: SQLI_VECTOR,
      cvssScore: 9.3,
      severity: 'Critical',
    });
    expect((await submit('sast-revue-express', 'rapport-sqli', SQLI_VECTOR)).correct).toBe(true);
  });

  it('termine la room SAST', async () => {
    let last: SubmitResult | null = null;
    for (const [key, answer] of Object.entries(STATIC_SOLUTIONS['sast-revue-express']!)) {
      last = await submit('sast-revue-express', key, answer);
      expect(last.correct, key).toBe(true);
    }
    expect(last?.roomCompleted).toBe(true);
  });

  it('rapports libres : CRUD, ordre des findings, export Markdown', async () => {
    const r = await post<ReportView>('/reports', {
      title: 'Audit interne 2026',
      client: 'Exemple SA',
      author: 'operator',
    });
    const a = await post<ReportFindingView>(`/reports/${r.id}/findings`, {
      title: 'A',
      cvssVector: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N',
    });
    const b = await post<ReportFindingView>(`/reports/${r.id}/findings`, {
      title: 'B | pipe',
      cvssVector: 'CVSS:4.0/AV:L/AC:H/AT:P/PR:H/UI:A/VC:L/VI:N/VA:N/SC:N/SI:N/SA:N',
      cwe: 'CWE-200',
    });
    expect([a.cvssScore, a.severity]).toEqual([7.1, 'High']);
    const reordered = await put<ReportView>(`/reports/${r.id}/findings-order`, {
      ids: [b.id, a.id],
    });
    expect(reordered.findingsList.map((f) => f.title)).toEqual(['B | pipe', 'A']);
    await put(`/reports/${r.id}/findings-order`, { ids: [a.id] }, 400);
    const invalidCwe = await app.inject({
      method: 'POST',
      url: `/reports/${r.id}/findings`,
      headers: W,
      payload: { title: 'x', cvssVector: SQLI_VECTOR, cwe: '89' },
    });
    expect(invalidCwe.statusCode).toBe(400);

    const list = await get<ReportSummaryView[]>('/reports');
    expect(list.find((x) => x.id === r.id)).toMatchObject({
      findings: 2,
      maxSeverity: 'High',
      roomSlug: null,
    });

    const md = await app.inject({ method: 'GET', url: `/reports/${r.id}/export.md`, headers: H });
    expect(md.headers['content-type']).toContain('text/markdown');
    expect(md.headers['content-disposition']).toContain('audit-interne-2026.md');
    expect(md.body).toContain('# Audit interne 2026');
    expect(md.body).toContain('B \\| pipe');
    expect(md.body).toContain('`CVSS:4.0/AV:N/AC:L/AT:N/PR:L/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N`');

    await call('DELETE', `/reports/${r.id}/findings/${a.id}`);
    expect((await get<ReportView>(`/reports/${r.id}`)).findingsList).toHaveLength(1);
    await call('DELETE', `/reports/${r.id}`);
    await call('GET', `/reports/${r.id}`, undefined, 404);
  });

  it('finding importé depuis l’historique du proxy', async () => {
    const ex = await sendShop(raw(['GET /api/v1/me HTTP/1.1', 'Host: shop.lab']));
    const f = await post<ReportFindingView>(`${SHOP}/report/from-proxy`, { historyId: ex.id });
    expect(f.stepsMd).toContain('GET /api/v1/me HTTP/1.1');
    expect(f.stepsMd).toContain('HTTP/1.1 401');
    expect(f.asset).toBe('shop.lab/api/v1/me');
  });
});
