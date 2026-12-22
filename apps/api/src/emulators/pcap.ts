import type { PcapLayerView, PcapPacketSummary } from '@mjh/shared';

/**
 * Analyseur PCAP minimaliste écrit en TypeScript pur (aucune dépendance native, pas de tshark) :
 * format libpcap classique (µs ou ns, deux boutismes), Ethernet / IP brut, ARP, IPv4, IPv6, TCP, UDP,
 * ICMP, DNS, HTTP/1.x et TLS (SNI du Client Hello). Pensé pour des captures pédagogiques de quelques
 * milliers de paquets, chargées en mémoire en lecture seule.
 */

export class PcapError extends Error {}

export type FieldValue = string | number;

export interface DecodedPacket {
  no: number;
  /** Horodatage absolu en millisecondes (fraction conservée). */
  tsMs: number;
  length: number;
  data: Uint8Array;
  layers: PcapLayerView[];
  /** Champs filtrables (valeurs multiples possibles, ex. ip.addr). */
  fields: Map<string, FieldValue[]>;
  protocols: Set<string>;
  protocol: string;
  src: string;
  dst: string;
  info: string;
  stream: number | null;
  /** Charge utile TCP/UDP (pour le suivi de flux). */
  payload: Uint8Array | null;
  tcp: { srcPort: number; dstPort: number; seq: number; flags: number } | null;
}

export interface ParsedCapture {
  linkType: string;
  packets: DecodedPacket[];
}

const LINKTYPES: Record<number, string> = { 1: 'Ethernet', 101: 'IP brut' };

/* ---------- Utilitaires ---------- */

const hex2 = (b: number) => b.toString(16).padStart(2, '0');
const mac = (d: Uint8Array, o: number) => Array.from(d.subarray(o, o + 6), hex2).join(':');
const ipv4 = (d: Uint8Array, o: number) => `${d[o]}.${d[o + 1]}.${d[o + 2]}.${d[o + 3]}`;

function ipv6(d: Uint8Array, o: number): string {
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) groups.push(((d[o + i]! << 8) | d[o + i + 1]!).toString(16));
  // Compression de la plus longue suite de zéros.
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    if (groups[i] !== '0') {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === '0') j++;
    if (j - i > bestLen && j - i > 1) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  if (best === -1) return groups.join(':');
  return `${groups.slice(0, best).join(':')}::${groups.slice(best + bestLen).join(':')}`;
}

const u16 = (d: Uint8Array, o: number) => (d[o]! << 8) | d[o + 1]!;
const u32 = (d: Uint8Array, o: number) =>
  ((d[o]! << 24) >>> 0) + ((d[o + 1]! << 16) | (d[o + 2]! << 8) | d[o + 3]!);

function ascii(d: Uint8Array): string {
  let s = '';
  for (const b of d) s += String.fromCharCode(b);
  return s;
}

/** Rendu texte « à la Wireshark » : caractères non imprimables remplacés par un point. */
export function printable(d: Uint8Array): string {
  let s = '';
  for (const b of d)
    s +=
      b === 9 || b === 10 || b === 13 || (b >= 32 && b < 127)
        ? String.fromCharCode(b)
        : b >= 160
          ? String.fromCharCode(b)
          : '.';
  return s;
}

function addField(p: DecodedPacket, name: string, value: FieldValue): void {
  const list = p.fields.get(name);
  if (list) list.push(value);
  else p.fields.set(name, [value]);
}

/* ---------- Lecture du conteneur libpcap ---------- */

interface RawRecord {
  tsMs: number;
  data: Uint8Array;
  origLen: number;
}

export function readPcap(buf: Uint8Array): { linkType: number; records: RawRecord[] } {
  if (buf.length < 24) throw new PcapError('Fichier trop court pour être un PCAP.');
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const magicBE = view.getUint32(0, false);
  let little: boolean;
  let nano: boolean;
  if (magicBE === 0xa1b2c3d4 || magicBE === 0xa1b23c4d) {
    little = false;
    nano = magicBE === 0xa1b23c4d;
  } else {
    const magicLE = view.getUint32(0, true);
    if (magicLE !== 0xa1b2c3d4 && magicLE !== 0xa1b23c4d) {
      throw new PcapError(
        'Format non reconnu : seul le PCAP classique (libpcap) est pris en charge, pas le PCAPNG.',
      );
    }
    little = true;
    nano = magicLE === 0xa1b23c4d;
  }
  const linkType = view.getUint32(20, little);
  if (!(linkType in LINKTYPES))
    throw new PcapError(`Type de lien ${linkType} non pris en charge (Ethernet ou IP brut).`);
  const records: RawRecord[] = [];
  let off = 24;
  while (off + 16 <= buf.length) {
    const sec = view.getUint32(off, little);
    const frac = view.getUint32(off + 4, little);
    const capLen = view.getUint32(off + 8, little);
    const origLen = view.getUint32(off + 12, little);
    off += 16;
    if (capLen > 262_144 || off + capLen > buf.length)
      throw new PcapError(`Enregistrement ${records.length + 1} tronqué ou corrompu.`);
    records.push({
      tsMs: sec * 1000 + (nano ? frac / 1e6 : frac / 1e3),
      data: buf.subarray(off, off + capLen),
      origLen,
    });
    off += capLen;
    if (records.length > 200_000)
      throw new PcapError('Capture trop volumineuse pour l’analyseur pédagogique.');
  }
  return { linkType, records };
}

/* ---------- Couches applicatives ---------- */

const DNS_TYPES: Record<number, string> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  6: 'SOA',
  12: 'PTR',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  65: 'HTTPS',
  255: 'ANY',
};

function readDnsName(d: Uint8Array, start: number): { name: string; end: number } {
  const labels: string[] = [];
  let off = start;
  let end = -1;
  let jumps = 0;
  while (off < d.length) {
    const len = d[off]!;
    if (len === 0) {
      off++;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (off + 1 >= d.length || ++jumps > 20) throw new PcapError('nom DNS invalide');
      if (end === -1) end = off + 2;
      off = ((len & 0x3f) << 8) | d[off + 1]!;
      continue;
    }
    if (off + 1 + len > d.length) throw new PcapError('nom DNS tronqué');
    labels.push(ascii(d.subarray(off + 1, off + 1 + len)));
    off += 1 + len;
  }
  return { name: labels.join('.') || '<Root>', end: end === -1 ? off : end };
}

function decodeDns(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 12) return;
  const id = u16(d, 0);
  const flags = u16(d, 2);
  const response = (flags & 0x8000) !== 0;
  const rcode = flags & 0xf;
  const qd = u16(d, 4);
  const an = u16(d, 6);
  const fields: PcapLayerView['fields'] = [
    { name: 'Identifiant de transaction', value: `0x${id.toString(16).padStart(4, '0')}` },
    { name: 'Type', value: response ? 'Réponse' : 'Requête' },
    { name: 'Questions', value: String(qd) },
    { name: 'Réponses', value: String(an) },
  ];
  addField(p, 'dns.id', id);
  addField(p, 'dns.flags.response', response ? 1 : 0);
  addField(p, 'dns.flags.rcode', rcode);
  p.protocols.add('dns');
  let off = 12;
  const queries: string[] = [];
  try {
    for (let i = 0; i < qd && off < d.length; i++) {
      const q = readDnsName(d, off);
      const qtype = DNS_TYPES[u16(d, q.end)] ?? String(u16(d, q.end));
      off = q.end + 4;
      queries.push(`${qtype} ${q.name}`);
      addField(p, 'dns.qry.name', q.name);
      addField(p, 'dns.qry.type', qtype);
      fields.push({ name: `Question ${i + 1}`, value: `${q.name} (${qtype})` });
    }
    const answers: string[] = [];
    for (let i = 0; i < an && off < d.length; i++) {
      const r = readDnsName(d, off);
      const type = u16(d, r.end);
      const ttl = u32(d, r.end + 4);
      const rdlen = u16(d, r.end + 8);
      const rd = r.end + 10;
      let value = '';
      if (type === 1 && rdlen === 4) {
        value = ipv4(d, rd);
        addField(p, 'dns.a', value);
      } else if (type === 28 && rdlen === 16) {
        value = ipv6(d, rd);
        addField(p, 'dns.aaaa', value);
      } else if (type === 5 || type === 12 || type === 2) {
        value = readDnsName(d, rd).name;
        addField(p, type === 5 ? 'dns.cname' : 'dns.ptr', value);
      } else if (type === 16) {
        const parts: string[] = [];
        for (let o = rd; o < rd + rdlen;) {
          const l = d[o]!;
          parts.push(ascii(d.subarray(o + 1, o + 1 + l)));
          o += 1 + l;
        }
        value = parts.join('');
        addField(p, 'dns.txt', value);
      } else {
        value = `${rdlen} octets`;
      }
      const t = DNS_TYPES[type] ?? String(type);
      answers.push(`${t} ${value}`);
      fields.push({ name: `Réponse ${i + 1}`, value: `${r.name} ${t} ${value} (TTL ${ttl})` });
      off = rd + rdlen;
    }
    p.protocol = 'DNS';
    p.info = response
      ? `Réponse à la requête standard 0x${id.toString(16).padStart(4, '0')} ${queries.join(' ')}${rcode === 3 ? ' Nom inexistant (NXDOMAIN)' : ''} ${answers.join(' ')}`.trim()
      : `Requête standard 0x${id.toString(16).padStart(4, '0')} ${queries.join(' ')}`;
  } catch {
    p.info = 'Paquet DNS malformé';
  }
  p.layers.push({ name: 'Domain Name System', fields });
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS', 'PATCH', 'CONNECT'];

function decodeHttp(p: DecodedPacket, d: Uint8Array): boolean {
  const head = ascii(d.subarray(0, Math.min(d.length, 4096)));
  const firstLine = head.split('\r\n', 1)[0] ?? '';
  const isRequest =
    HTTP_METHODS.some((m) => firstLine.startsWith(`${m} `)) && /HTTP\/1\.[01]$/.test(firstLine);
  const isResponse = /^HTTP\/1\.[01] \d{3}/.test(firstLine);
  if (!isRequest && !isResponse) return false;
  p.protocols.add('http');
  p.protocol = 'HTTP';
  const fields: PcapLayerView['fields'] = [
    { name: isRequest ? 'Ligne de requête' : 'Ligne de statut', value: firstLine },
  ];
  const headerEnd = head.indexOf('\r\n\r\n');
  const headerLines = head
    .slice(firstLine.length + 2, headerEnd === -1 ? undefined : headerEnd)
    .split('\r\n');
  for (const line of headerLines) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const name = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    fields.push({ name, value });
    const lower = name.toLowerCase();
    if (lower === 'host') addField(p, 'http.host', value);
    if (lower === 'user-agent') addField(p, 'http.user_agent', value);
    if (lower === 'content-type') addField(p, 'http.content_type', value);
    if (lower === 'cookie') addField(p, 'http.cookie', value);
    if (lower === 'content-disposition') addField(p, 'http.content_disposition', value);
  }
  if (isRequest) {
    const [method = '', uri = ''] = firstLine.split(' ');
    addField(p, 'http.request', 1);
    addField(p, 'http.request.method', method);
    addField(p, 'http.request.uri', uri);
    p.info = firstLine;
  } else {
    const code = Number(firstLine.split(' ')[1]);
    addField(p, 'http.response', 1);
    addField(p, 'http.response.code', code);
    p.info = firstLine;
  }
  if (headerEnd !== -1 && d.length > headerEnd + 4) {
    const bodyLen = d.length - headerEnd - 4;
    fields.push({ name: 'Corps', value: `${bodyLen} octets` });
    addField(
      p,
      'http.file_data',
      printable(d.subarray(headerEnd + 4, Math.min(d.length, headerEnd + 4 + 2048))),
    );
  }
  p.layers.push({ name: 'Hypertext Transfer Protocol', fields });
  return true;
}

function decodeTls(p: DecodedPacket, d: Uint8Array): boolean {
  if (d.length < 6 || d[0] !== 0x16 || d[1] !== 0x03) return false;
  p.protocols.add('tls');
  p.protocol = 'TLSv1.2';
  const fields: PcapLayerView['fields'] = [{ name: 'Type de contenu', value: 'Handshake (22)' }];
  p.info = 'Handshake';
  if (d[5] === 1) {
    p.info = 'Client Hello';
    addField(p, 'tls.handshake.type', 1);
    // Parcours du Client Hello jusqu'à l'extension server_name (0x0000).
    try {
      let o = 9 + 2 + 32; // en-tête record (5) + handshake (4) + version (2) + random (32)
      o += 1 + d[o]!; // session id
      o += 2 + u16(d, o); // cipher suites
      o += 1 + d[o]!; // compression
      const extEnd = o + 2 + u16(d, o);
      o += 2;
      while (o + 4 <= extEnd && o + 4 <= d.length) {
        const type = u16(d, o);
        const len = u16(d, o + 2);
        if (type === 0 && len > 5) {
          const nameLen = u16(d, o + 7);
          const sni = ascii(d.subarray(o + 9, o + 9 + nameLen));
          addField(p, 'tls.handshake.extensions_server_name', sni);
          fields.push({ name: 'Server Name Indication (SNI)', value: sni });
          p.info = `Client Hello (SNI=${sni})`;
        }
        o += 4 + len;
      }
    } catch {
      /* extension illisible : on garde le résumé */
    }
  } else if (d[5] === 2) {
    p.info = 'Server Hello';
    addField(p, 'tls.handshake.type', 2);
  }
  p.layers.push({ name: 'Transport Layer Security', fields });
  return true;
}

/* ---------- Couches transport / réseau ---------- */

const TCP_FLAG_NAMES: [number, string][] = [
  [0x02, 'SYN'],
  [0x10, 'ACK'],
  [0x01, 'FIN'],
  [0x04, 'RST'],
  [0x08, 'PSH'],
  [0x20, 'URG'],
];

function decodeTcp(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 20) return;
  const srcPort = u16(d, 0);
  const dstPort = u16(d, 2);
  const seq = u32(d, 4);
  const ack = u32(d, 8);
  const dataOff = (d[12]! >> 4) * 4;
  const flags = d[13]!;
  const win = u16(d, 14);
  const payload = d.subarray(Math.min(dataOff, d.length));
  p.protocols.add('tcp');
  p.protocol = 'TCP';
  p.tcp = { srcPort, dstPort, seq, flags };
  p.payload = payload.length ? payload : null;
  const flagNames = TCP_FLAG_NAMES.filter(([bit]) => flags & bit).map(([, n]) => n);
  addField(p, 'tcp.srcport', srcPort);
  addField(p, 'tcp.dstport', dstPort);
  addField(p, 'tcp.port', srcPort);
  addField(p, 'tcp.port', dstPort);
  addField(p, 'tcp.seq_raw', seq);
  addField(p, 'tcp.len', payload.length);
  addField(p, 'tcp.window_size', win);
  addField(p, 'tcp.flags.syn', flags & 0x02 ? 1 : 0);
  addField(p, 'tcp.flags.ack', flags & 0x10 ? 1 : 0);
  addField(p, 'tcp.flags.fin', flags & 0x01 ? 1 : 0);
  addField(p, 'tcp.flags.reset', flags & 0x04 ? 1 : 0);
  addField(p, 'tcp.flags.push', flags & 0x08 ? 1 : 0);
  p.layers.push({
    name: 'Transmission Control Protocol',
    fields: [
      { name: 'Port source', value: String(srcPort) },
      { name: 'Port destination', value: String(dstPort) },
      { name: 'Numéro de séquence (brut)', value: String(seq) },
      { name: "Numéro d'acquittement (brut)", value: String(ack) },
      {
        name: 'Drapeaux',
        value: `0x${flags.toString(16).padStart(3, '0')} (${flagNames.join(', ') || 'aucun'})`,
      },
      { name: 'Fenêtre', value: String(win) },
      { name: 'Longueur des données', value: String(payload.length) },
    ],
  });
  p.info = `${srcPort} → ${dstPort} [${flagNames.join(', ')}] Win=${win} Len=${payload.length}`;
  if (payload.length) {
    if (
      !decodeHttp(p, payload) &&
      !decodeTls(p, payload) &&
      (srcPort === 53 || dstPort === 53) &&
      payload.length > 2
    ) {
      decodeDns(p, payload.subarray(2));
    }
  }
}

function decodeUdp(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 8) return;
  const srcPort = u16(d, 0);
  const dstPort = u16(d, 2);
  const len = u16(d, 4);
  const payload = d.subarray(8);
  p.protocols.add('udp');
  p.protocol = 'UDP';
  p.payload = payload.length ? payload : null;
  addField(p, 'udp.srcport', srcPort);
  addField(p, 'udp.dstport', dstPort);
  addField(p, 'udp.port', srcPort);
  addField(p, 'udp.port', dstPort);
  addField(p, 'udp.length', len);
  p.layers.push({
    name: 'User Datagram Protocol',
    fields: [
      { name: 'Port source', value: String(srcPort) },
      { name: 'Port destination', value: String(dstPort) },
      { name: 'Longueur', value: String(len) },
    ],
  });
  p.info = `${srcPort} → ${dstPort} Len=${payload.length}`;
  if (srcPort === 53 || dstPort === 53 || srcPort === 5353 || dstPort === 5353)
    decodeDns(p, payload);
}

const ICMP_TYPES: Record<number, string> = {
  0: 'Echo (ping) reply',
  3: 'Destination unreachable',
  8: 'Echo (ping) request',
  11: 'Time-to-live exceeded',
};

function decodeIcmp(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 4) return;
  const type = d[0]!;
  const code = d[1]!;
  p.protocols.add('icmp');
  p.protocol = 'ICMP';
  addField(p, 'icmp.type', type);
  addField(p, 'icmp.code', code);
  const label = ICMP_TYPES[type] ?? `Type ${type}`;
  p.info =
    d.length >= 8 && (type === 0 || type === 8)
      ? `${label} id=0x${u16(d, 4).toString(16).padStart(4, '0')}, seq=${u16(d, 6)}`
      : label;
  p.payload = d.length > 8 ? d.subarray(8) : null;
  p.layers.push({
    name: 'Internet Control Message Protocol',
    fields: [
      { name: 'Type', value: `${type} (${label})` },
      { name: 'Code', value: String(code) },
    ],
  });
}

const IP_PROTOS: Record<number, string> = { 1: 'ICMP', 6: 'TCP', 17: 'UDP', 58: 'ICMPv6' };

function decodeIpv4(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 20 || d[0]! >> 4 !== 4) return;
  const ihl = (d[0]! & 0x0f) * 4;
  const totalLen = u16(d, 2);
  const id = u16(d, 4);
  const ttl = d[8]!;
  const proto = d[9]!;
  const src = ipv4(d, 12);
  const dst = ipv4(d, 16);
  p.protocols.add('ip');
  p.protocol = 'IPv4';
  p.src = src;
  p.dst = dst;
  addField(p, 'ip.src', src);
  addField(p, 'ip.dst', dst);
  addField(p, 'ip.addr', src);
  addField(p, 'ip.addr', dst);
  addField(p, 'ip.ttl', ttl);
  addField(p, 'ip.proto', proto);
  addField(p, 'ip.id', id);
  addField(p, 'ip.len', totalLen);
  p.layers.push({
    name: 'Internet Protocol Version 4',
    fields: [
      { name: 'Source', value: src },
      { name: 'Destination', value: dst },
      { name: 'Longueur totale', value: String(totalLen) },
      { name: 'Identification', value: `0x${id.toString(16).padStart(4, '0')}` },
      { name: 'TTL', value: String(ttl) },
      { name: 'Protocole', value: `${IP_PROTOS[proto] ?? 'Autre'} (${proto})` },
    ],
  });
  p.info = `${IP_PROTOS[proto] ?? `Protocole ${proto}`}`;
  const payload = d.subarray(ihl, Math.min(d.length, Math.max(ihl, totalLen)));
  if (proto === 6) decodeTcp(p, payload);
  else if (proto === 17) decodeUdp(p, payload);
  else if (proto === 1) decodeIcmp(p, payload);
}

function decodeIpv6(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 40) return;
  const next = d[6]!;
  const src = ipv6(d, 8);
  const dst = ipv6(d, 24);
  p.protocols.add('ipv6');
  p.protocol = 'IPv6';
  p.src = src;
  p.dst = dst;
  addField(p, 'ipv6.src', src);
  addField(p, 'ipv6.dst', dst);
  addField(p, 'ipv6.addr', src);
  addField(p, 'ipv6.addr', dst);
  p.layers.push({
    name: 'Internet Protocol Version 6',
    fields: [
      { name: 'Source', value: src },
      { name: 'Destination', value: dst },
      { name: 'En-tête suivant', value: `${IP_PROTOS[next] ?? 'Autre'} (${next})` },
    ],
  });
  const payload = d.subarray(40);
  if (next === 6) decodeTcp(p, payload);
  else if (next === 17) decodeUdp(p, payload);
}

function decodeArp(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 28) return;
  const op = u16(d, 6);
  const sha = mac(d, 8);
  const spa = ipv4(d, 14);
  const tpa = ipv4(d, 24);
  p.protocols.add('arp');
  p.protocol = 'ARP';
  addField(p, 'arp.opcode', op);
  addField(p, 'arp.src.proto_ipv4', spa);
  addField(p, 'arp.dst.proto_ipv4', tpa);
  p.info = op === 1 ? `Who has ${tpa}? Tell ${spa}` : `${spa} is at ${sha}`;
  p.layers.push({
    name: 'Address Resolution Protocol',
    fields: [
      { name: 'Opération', value: op === 1 ? 'requête (1)' : 'réponse (2)' },
      { name: 'MAC émetteur', value: sha },
      { name: 'IP émetteur', value: spa },
      { name: 'IP cible', value: tpa },
    ],
  });
}

function decodeEthernet(p: DecodedPacket, d: Uint8Array): void {
  if (d.length < 14) return;
  const dstMac = mac(d, 0);
  const srcMac = mac(d, 6);
  let type = u16(d, 12);
  let off = 14;
  if (type === 0x8100 && d.length >= 18) {
    type = u16(d, 16);
    off = 18;
  }
  p.protocols.add('eth');
  p.src = srcMac;
  p.dst = dstMac;
  addField(p, 'eth.src', srcMac);
  addField(p, 'eth.dst', dstMac);
  addField(p, 'eth.addr', srcMac);
  addField(p, 'eth.addr', dstMac);
  addField(p, 'eth.type', type);
  p.layers.push({
    name: 'Ethernet II',
    fields: [
      { name: 'Destination', value: dstMac },
      { name: 'Source', value: srcMac },
      { name: 'Type', value: `0x${type.toString(16).padStart(4, '0')}` },
    ],
  });
  const payload = d.subarray(off);
  if (type === 0x0800) decodeIpv4(p, payload);
  else if (type === 0x86dd) decodeIpv6(p, payload);
  else if (type === 0x0806) decodeArp(p, payload);
}

/* ---------- Capture complète ---------- */

export function parseCapture(buf: Uint8Array): ParsedCapture {
  const { linkType, records } = readPcap(buf);
  const streams = new Map<string, number>();
  const packets = records.map((r, i): DecodedPacket => {
    const p: DecodedPacket = {
      no: i + 1,
      tsMs: r.tsMs,
      length: r.origLen,
      data: r.data,
      layers: [],
      fields: new Map(),
      protocols: new Set(['frame']),
      protocol: 'Données',
      src: '',
      dst: '',
      info: '',
      stream: null,
      payload: null,
      tcp: null,
    };
    addField(p, 'frame.number', p.no);
    addField(p, 'frame.len', r.origLen);
    if (linkType === 1) decodeEthernet(p, r.data);
    else decodeIpv4(p, r.data);
    if (p.tcp) {
      const a = `${p.src}:${p.tcp.srcPort}`;
      const b = `${p.dst}:${p.tcp.dstPort}`;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      let idx = streams.get(key);
      if (idx === undefined) {
        idx = streams.size;
        streams.set(key, idx);
      }
      p.stream = idx;
      addField(p, 'tcp.stream', idx);
    }
    if (p.payload && !['DNS', 'HTTP', 'TLSv1.2'].includes(p.protocol)) p.protocols.add('data');
    p.layers.unshift({
      name: `Trame ${p.no}`,
      fields: [
        { name: 'Horodatage', value: new Date(r.tsMs).toISOString() },
        { name: 'Longueur sur le fil', value: `${r.origLen} octets` },
        { name: 'Longueur capturée', value: `${r.data.length} octets` },
      ],
    });
    return p;
  });
  return { linkType: LINKTYPES[linkType] ?? String(linkType), packets };
}

export function summarize(p: DecodedPacket, firstTsMs: number): PcapPacketSummary {
  return {
    no: p.no,
    time: Math.round((p.tsMs - firstTsMs) * 1000) / 1e6,
    src: p.src,
    dst: p.dst,
    protocol: p.protocol,
    length: p.length,
    info: p.info,
    stream: p.stream,
  };
}

/* ---------- Suivi de flux TCP (« Follow TCP Stream ») ---------- */

export function followTcpStream(
  packets: DecodedPacket[],
  index: number,
): {
  client: string;
  server: string;
  segments: { from: 'client' | 'server'; text: string; bytes: number }[];
} | null {
  const inStream = packets.filter((p) => p.stream === index && p.tcp);
  const first = inStream[0];
  if (!first?.tcp) return null;
  // Le client est l'émetteur du premier SYN (ou à défaut du premier paquet).
  const syn = inStream.find((p) => p.tcp && p.tcp.flags & 0x02 && !(p.tcp.flags & 0x10)) ?? first;
  const client = `${syn.src}:${syn.tcp!.srcPort}`;
  const server = `${syn.dst}:${syn.tcp!.dstPort}`;
  const seen = new Set<string>();
  const segments: { from: 'client' | 'server'; text: string; bytes: number }[] = [];
  for (const p of inStream) {
    if (!p.payload || !p.tcp) continue;
    const from = `${p.src}:${p.tcp.srcPort}` === client ? 'client' : 'server';
    const key = `${from}:${p.tcp.seq}:${p.payload.length}`;
    if (seen.has(key)) continue; // retransmission
    seen.add(key);
    const last = segments.at(-1);
    const text = printable(p.payload);
    if (last && last.from === from) {
      last.text += text;
      last.bytes += p.payload.length;
    } else segments.push({ from, text, bytes: p.payload.length });
  }
  return { client, server, segments };
}
