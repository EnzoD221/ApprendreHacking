import { describe, expect, it } from 'vitest';
import {
  PcapWriter,
  TCP,
  dnsQuery,
  dnsResponse,
  text,
  tlsClientHello,
} from '@mjh/content-sync/gen';
import { FilterError, evalFilter, parseFilter } from './pcap-filter.ts';
import { PcapError, followTcpStream, parseCapture, printable } from './pcap.ts';
import { SAST_RULES, detectLanguage, scanSource } from './sast.ts';
import {
  SiemQueryError,
  applyCommands,
  flattenRecord,
  matchesExpr,
  parseSiemQuery,
  type SiemRecord,
} from './siem-query.ts';

/** Tests unitaires des émulateurs (sans base ni serveur). */

describe('langage de requête SIEM', () => {
  const rows: SiemRecord[] = [
    flattenRecord({
      user: { name: 'a.durand' },
      source: { ip: '10.0.0.1' },
      event: { outcome: 'failure' },
      bytes: 120,
    }),
    flattenRecord({
      user: { name: 'b.martin' },
      source: { ip: '10.0.0.1' },
      event: { outcome: 'failure' },
      bytes: 80,
    }),
    flattenRecord({
      user: { name: 'a.durand' },
      source: { ip: '10.0.0.2' },
      event: { outcome: 'success' },
      bytes: 4000,
    }),
  ];
  const search = (q: string) => {
    const parsed = parseSiemQuery(q);
    const hits = rows.filter((r) => matchesExpr(r, parsed.filter, () => JSON.stringify(r)));
    return {
      hits,
      ...applyCommands(
        hits.map((record) => ({ record })),
        parsed.commands,
      ),
    };
  };

  it('aplatit les objets en champs pointés', () => {
    expect(rows[0]).toMatchObject({ 'user.name': 'a.durand', 'source.ip': '10.0.0.1', bytes: 120 });
  });

  it('champs, jokers, comparaisons, booléens et parenthèses', () => {
    expect(search('user.name:a.*').hits).toHaveLength(2);
    expect(search('bytes>=100').hits).toHaveLength(2);
    expect(search('event.outcome:failure AND NOT user.name:b.martin').hits).toHaveLength(1);
    expect(search('(source.ip:10.0.0.2 OR bytes<100) user.name:*').hits).toHaveLength(2);
    expect(search('4000').hits).toHaveLength(1); // texte libre
    expect(search('').hits).toHaveLength(3);
  });

  it('pipeline stats / where / sort / head / table', () => {
    const r = search(
      '* | stats count, dc(user.name) by source.ip | where count > 1 | sort -count | head 5',
    );
    expect(r.table).toEqual({
      columns: ['source.ip', 'count', 'dc(user.name)'],
      rows: [['10.0.0.1', 2, 2]],
    });
    const t = search('event.outcome:failure | table user.name, bytes');
    expect(t.table?.rows).toEqual([
      ['a.durand', 120],
      ['b.martin', 80],
    ]);
  });

  it('signale les erreurs de syntaxe en français', () => {
    expect(() => parseSiemQuery('user.name:"x')).toThrow(SiemQueryError);
    expect(() => parseSiemQuery('(a:b')).toThrow(SiemQueryError);
    expect(() => parseSiemQuery('a:b | inconnue')).toThrow(/inconnue/);
  });
});

describe('analyseur PCAP et filtres', () => {
  const client = { mac: '02:00:00:00:00:01', ip: '10.1.1.10' };
  const server = { mac: '02:00:00:00:00:02', ip: '192.0.2.80' };
  const dns = { mac: '02:00:00:00:00:03', ip: '10.1.1.53' };
  const t0 = Date.UTC(2026, 11, 1, 12);

  function build(): Uint8Array {
    const w = new PcapWriter();
    w.udp(t0, client, 53001, dns, 53, dnsQuery(0x1111, 'intranet.exemple.lab', 'A'));
    w.udp(
      t0 + 5,
      dns,
      53,
      client,
      53001,
      dnsResponse(0x1111, 'intranet.exemple.lab', 'A', ['192.0.2.80']),
    );
    w.tcpSession(t0 + 10, client, 40000, server, 80, [
      {
        from: 'client',
        data: text('GET /index.html HTTP/1.1\r\nHost: intranet.exemple.lab\r\n\r\n'),
      },
      { from: 'server', data: text('HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello') },
    ]);
    w.tcpSession(t0 + 100, client, 40001, server, 443, [
      { from: 'client', data: tlsClientHello('secure.exemple.lab') },
    ]);
    return w.toBuffer();
  }

  const cap = parseCapture(build());
  const count = (f: string) => cap.packets.filter((p) => evalFilter(parseFilter(f), p)).length;

  it('décode les couches et les protocoles', () => {
    expect(cap.linkType).toBe('Ethernet');
    expect(count('dns')).toBe(2);
    expect(count('http')).toBe(2);
    expect(count('tls.handshake.extensions_server_name == "secure.exemple.lab"')).toBe(1);
    const syn = cap.packets.find((p) => p.tcp && p.tcp.flags === TCP.SYN)!;
    expect(syn.layers.map((l) => l.name)).toEqual([
      `Trame ${syn.no}`,
      'Ethernet II',
      'Internet Protocol Version 4',
      'Transmission Control Protocol',
    ]);
  });

  it('filtres : comparaisons, CIDR, contains, matches, négation', () => {
    expect(count('ip.dst == 192.0.2.0/24 && tcp.flags.syn == 1 && tcp.flags.ack == 0')).toBe(2);
    expect(count('http.request.uri contains "index"')).toBe(1);
    expect(count('dns.qry.name matches "^intranet\\\\."')).toBe(2);
    expect(count('!tcp')).toBe(2);
    expect(count('tcp.port in {80 443}')).toBeGreaterThan(4);
    expect(count('')).toBe(cap.packets.length);
  });

  it('refuse les filtres invalides', () => {
    expect(() => parseFilter('ip.addr ==')).toThrow(FilterError);
    expect(() => parseFilter('champ.inconnu == 1')).toThrow(FilterError);
    expect(() => parseFilter('dns.qry.name matches "("')).toThrow(FilterError);
  });

  it('reconstitue un flux TCP', () => {
    const http = cap.packets.find((p) => p.protocols.has('http'))!;
    const s = followTcpStream(cap.packets, http.stream!)!;
    expect(s.client).toBe('10.1.1.10:40000');
    expect(s.segments.map((x) => x.from)).toEqual(['client', 'server']);
    expect(s.segments[1]!.text).toContain('hello');
  });

  it('rejette un fichier qui n’est pas un pcap et affiche les octets non imprimables', () => {
    expect(() => parseCapture(new Uint8Array([1, 2, 3, 4]))).toThrow(PcapError);
    expect(() => parseCapture(new TextEncoder().encode('x'.repeat(64)))).toThrow(PcapError);
    expect(printable(Uint8Array.from([0x41, 0x00, 0x42]))).toBe('A.B');
  });
});

describe('SAST', () => {
  const scan = (file: string, code: string) => scanSource(file, code, SAST_RULES);

  it('détecte le langage par extension', () => {
    expect(detectLanguage('a.py')).toBe('python');
    expect(detectLanguage('b.mjs')).toBe('javascript');
    expect(detectLanguage('c.php')).toBe('php');
    expect(detectLanguage('README')).toBe('text');
  });

  it('suit la donnée teintée jusqu’au puits (propagation)', () => {
    const f = scan(
      'a.py',
      [
        'from flask import request',
        'q = request.args.get("q")',
        'term = q.strip()',
        'cur.execute(f"SELECT * FROM t WHERE x = \'{term}\'")',
      ].join('\n'),
    );
    expect(f).toEqual([
      expect.objectContaining({
        line: 4,
        confidence: 'high',
        tainted: expect.arrayContaining(['term']),
      }),
    ]);
    expect(f[0]!.rule.cwe).toBe('CWE-89');
  });

  it('requête paramétrée et constante : pas d’alerte haute', () => {
    const safe = scan(
      'a.py',
      [
        'from flask import request',
        'q = request.args.get("q")',
        'cur.execute("SELECT * FROM t WHERE x = ?", (q,))',
      ].join('\n'),
    );
    expect(safe).toEqual([]);
    const constant = scan(
      'a.py',
      ['TABLE = "audit"', 'cur.execute(f"SELECT * FROM {TABLE}")'].join('\n'),
    );
    expect(constant.every((x) => x.confidence === 'low')).toBe(true);
  });

  it('assainisseur : la donnée n’est plus teintée', () => {
    const code = [
      'from flask import request',
      'from werkzeug.utils import secure_filename',
      'name = secure_filename(request.args.get("f"))',
      'open(os.path.join(BASE, name))',
    ].join('\n');
    expect(scan('a.py', code).filter((x) => x.rule.cwe === 'CWE-22')).toEqual([]);
  });

  it('ignore les commentaires et détecte secrets et aléa faible en JS', () => {
    const f = scan(
      'n.js',
      [
        '// eval(userInput)',
        'const API_KEY = "sk_live_9f8e7d6c5b4a39281706";',
        'const token = Math.random().toString(36);',
      ].join('\n'),
    );
    expect(f.map((x) => x.rule.id).sort()).toEqual(['MJH-RAND-001', 'MJH-SECRET-001']);
  });
});
