/**
 * Écriture de captures libpcap (Ethernet + IPv4 + TCP/UDP) pour générer des jeux de données
 * pédagogiques reproductibles et pour les tests de l'analyseur. Aucune capture réelle.
 */

export interface Endpoint {
  mac: string;
  ip: string;
}

function macBytes(mac: string): number[] {
  return mac.split(':').map((h) => Number.parseInt(h, 16));
}

function ipBytes(ip: string): number[] {
  return ip.split('.').map(Number);
}

function checksum(bytes: number[]): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i += 2) sum += ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
  while (sum > 0xffff) sum = (sum & 0xffff) + (sum >>> 16);
  return ~sum & 0xffff;
}

const be16 = (n: number) => [(n >>> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];

export const TCP = { FIN: 0x01, SYN: 0x02, RST: 0x04, PSH: 0x08, ACK: 0x10 } as const;

export class PcapWriter {
  private readonly records: { tsMs: number; frame: Uint8Array }[] = [];
  private ipId = 0x1200;

  frame(tsMs: number, frame: Uint8Array): void {
    this.records.push({ tsMs, frame });
  }

  private ipv4(
    src: Endpoint,
    dst: Endpoint,
    proto: number,
    payload: number[],
    ttl: number,
  ): number[] {
    const total = 20 + payload.length;
    const header = [
      0x45,
      0,
      ...be16(total),
      ...be16(this.ipId++ & 0xffff),
      0x40,
      0,
      ttl,
      proto,
      0,
      0,
      ...ipBytes(src.ip),
      ...ipBytes(dst.ip),
    ];
    const cs = checksum(header);
    header[10] = cs >>> 8;
    header[11] = cs & 0xff;
    return [...macBytes(dst.mac), ...macBytes(src.mac), 0x08, 0x00, ...header, ...payload];
  }

  udp(
    tsMs: number,
    src: Endpoint,
    srcPort: number,
    dst: Endpoint,
    dstPort: number,
    data: Uint8Array,
    ttl = 64,
  ): void {
    const len = 8 + data.length;
    const seg = [...be16(srcPort), ...be16(dstPort), ...be16(len), 0, 0, ...data];
    const pseudo = [...ipBytes(src.ip), ...ipBytes(dst.ip), 0, 17, ...be16(len)];
    const cs = checksum([...pseudo, ...seg]) || 0xffff;
    seg[6] = cs >>> 8;
    seg[7] = cs & 0xff;
    this.frame(tsMs, Uint8Array.from(this.ipv4(src, dst, 17, seg, ttl)));
  }

  tcp(
    tsMs: number,
    src: Endpoint,
    srcPort: number,
    dst: Endpoint,
    dstPort: number,
    seq: number,
    ack: number,
    flags: number,
    data: Uint8Array = new Uint8Array(),
    ttl = 64,
  ): void {
    const seg = [
      ...be16(srcPort),
      ...be16(dstPort),
      ...be32(seq >>> 0),
      ...be32(ack >>> 0),
      0x50,
      flags,
      ...be16(64240),
      0,
      0,
      0,
      0,
      ...data,
    ];
    const pseudo = [...ipBytes(src.ip), ...ipBytes(dst.ip), 0, 6, ...be16(seg.length)];
    const cs = checksum([...pseudo, ...seg]);
    seg[16] = cs >>> 8;
    seg[17] = cs & 0xff;
    this.frame(tsMs, Uint8Array.from(this.ipv4(src, dst, 6, seg, ttl)));
  }

  /**
   * Session TCP complète : poignée de main, échanges (découpés en segments de 1200 octets), fermeture.
   * Renvoie l'horodatage du dernier paquet.
   */
  tcpSession(
    startMs: number,
    client: Endpoint,
    clientPort: number,
    server: Endpoint,
    serverPort: number,
    exchanges: { from: 'client' | 'server'; data: Uint8Array }[],
    isn = 0x10000000,
  ): number {
    let t = startMs;
    let cSeq = isn;
    let sSeq = (isn * 7 + 12345) >>> 0;
    const step = () => (t += 0.8 + ((cSeq + sSeq) % 7) / 10);
    this.tcp(t, client, clientPort, server, serverPort, cSeq, 0, TCP.SYN);
    step();
    this.tcp(t, server, serverPort, client, clientPort, sSeq, cSeq + 1, TCP.SYN | TCP.ACK);
    step();
    cSeq += 1;
    sSeq += 1;
    this.tcp(t, client, clientPort, server, serverPort, cSeq, sSeq, TCP.ACK);
    for (const ex of exchanges) {
      for (let off = 0; off < ex.data.length; off += 1200) {
        const chunk = ex.data.subarray(off, off + 1200);
        step();
        if (ex.from === 'client') {
          this.tcp(t, client, clientPort, server, serverPort, cSeq, sSeq, TCP.PSH | TCP.ACK, chunk);
          cSeq += chunk.length;
          step();
          this.tcp(t, server, serverPort, client, clientPort, sSeq, cSeq, TCP.ACK);
        } else {
          this.tcp(t, server, serverPort, client, clientPort, sSeq, cSeq, TCP.PSH | TCP.ACK, chunk);
          sSeq += chunk.length;
          step();
          this.tcp(t, client, clientPort, server, serverPort, cSeq, sSeq, TCP.ACK);
        }
      }
    }
    step();
    this.tcp(t, client, clientPort, server, serverPort, cSeq, sSeq, TCP.FIN | TCP.ACK);
    step();
    this.tcp(t, server, serverPort, client, clientPort, sSeq, cSeq + 1, TCP.FIN | TCP.ACK);
    step();
    this.tcp(t, client, clientPort, server, serverPort, cSeq + 1, sSeq + 1, TCP.ACK);
    return t;
  }

  /** Sérialise au format libpcap (petit-boutiste, microsecondes, LINKTYPE_ETHERNET). */
  toBuffer(): Uint8Array {
    const sorted = [...this.records].sort((a, b) => a.tsMs - b.tsMs);
    const size = 24 + sorted.reduce((a, r) => a + 16 + r.frame.length, 0);
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0xa1b2c3d4, true);
    view.setUint16(4, 2, true);
    view.setUint16(6, 4, true);
    view.setUint32(16, 65535, true);
    view.setUint32(20, 1, true);
    let off = 24;
    for (const r of sorted) {
      const sec = Math.floor(r.tsMs / 1000);
      const usec = Math.round((r.tsMs - sec * 1000) * 1000);
      view.setUint32(off, sec, true);
      view.setUint32(off + 4, usec, true);
      view.setUint32(off + 8, r.frame.length, true);
      view.setUint32(off + 12, r.frame.length, true);
      out.set(r.frame, off + 16);
      off += 16 + r.frame.length;
    }
    return out;
  }
}

/* ---------- Messages DNS ---------- */

const DNS_TYPE_CODES: Record<string, number> = { A: 1, CNAME: 5, TXT: 16, AAAA: 28 };

function encodeName(name: string): number[] {
  const out: number[] = [];
  for (const label of name.split('.')) {
    const bytes = [...new TextEncoder().encode(label)];
    out.push(bytes.length, ...bytes);
  }
  out.push(0);
  return out;
}

export function dnsQuery(
  id: number,
  name: string,
  type: keyof typeof DNS_TYPE_CODES = 'A',
): Uint8Array {
  return Uint8Array.from([
    ...be16(id),
    0x01,
    0x00,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    ...encodeName(name),
    ...be16(DNS_TYPE_CODES[type]!),
    0,
    1,
  ]);
}

export function dnsResponse(
  id: number,
  name: string,
  type: keyof typeof DNS_TYPE_CODES,
  answers: string[],
  rcode = 0,
): Uint8Array {
  const q = [...encodeName(name), ...be16(DNS_TYPE_CODES[type]!), 0, 1];
  const ans: number[] = [];
  for (const a of answers) {
    let rdata: number[];
    if (type === 'A') rdata = ipBytes(a);
    else if (type === 'TXT') {
      const bytes = [...new TextEncoder().encode(a)];
      rdata = [bytes.length, ...bytes];
    } else rdata = encodeName(a);
    ans.push(
      0xc0,
      0x0c,
      ...be16(DNS_TYPE_CODES[type]!),
      0,
      1,
      ...be32(300),
      ...be16(rdata.length),
      ...rdata,
    );
  }
  return Uint8Array.from([
    ...be16(id),
    0x81,
    0x80 | rcode,
    0,
    1,
    ...be16(answers.length),
    0,
    0,
    0,
    0,
    ...q,
    ...ans,
  ]);
}

/** Client Hello TLS minimal portant une extension SNI (suffisant pour l'analyse pédagogique). */
export function tlsClientHello(sni: string): Uint8Array {
  const name = [...new TextEncoder().encode(sni)];
  const sniExt = [
    0,
    0,
    ...be16(name.length + 5),
    ...be16(name.length + 3),
    0,
    ...be16(name.length),
    ...name,
  ];
  const body = [
    0x03,
    0x03,
    ...new Array<number>(32).fill(0x2a),
    0,
    0,
    2,
    0x13,
    0x01,
    1,
    0,
    ...be16(sniExt.length),
    ...sniExt,
  ];
  const hs = [1, 0, ...be16(body.length), ...body];
  return Uint8Array.from([0x16, 0x03, 0x01, ...be16(hs.length), ...hs]);
}

export const text = (s: string): Uint8Array => new TextEncoder().encode(s);
