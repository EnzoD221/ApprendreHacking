import type { DecodedPacket, FieldValue } from './pcap.ts';

/**
 * Filtres d'affichage « à la Wireshark » (sous-ensemble) :
 *   ip.addr == 10.0.0.5 && tcp.port == 80
 *   dns && !(dns.qry.name contains "microsoft")
 *   ip.src == 10.20.0.0/16 or http.request.method == "POST"
 *   frame.len > 1000   tcp.flags.syn == 1 and tcp.flags.ack == 0   http.host matches "^cdn\."
 *
 * Un nom seul teste la présence d'un protocole (tcp, dns, http…) ou d'un champ.
 * Champs à valeurs multiples (ip.addr, tcp.port) : « == » est vrai si UNE valeur correspond ;
 * « != » est la négation de « == » (comportement de Wireshark ≥ 3.6).
 */

export class FilterError extends Error {}

type Op = '==' | '!=' | '>' | '<' | '>=' | '<=' | 'contains' | 'matches';

type Node =
  | { type: 'and' | 'or'; left: Node; right: Node }
  | { type: 'not'; expr: Node }
  | { type: 'exists'; field: string }
  | { type: 'cmp'; field: string; op: Op; value: string; quoted: boolean };

type Tok = {
  k: 'op' | 'word' | 'str' | 'lp' | 'rp' | 'lb' | 'rb' | 'and' | 'or' | 'not';
  v: string;
};

const OP_ALIASES: Record<string, Op> = {
  eq: '==',
  ne: '!=',
  gt: '>',
  lt: '<',
  ge: '>=',
  le: '<=',
  contains: 'contains',
  matches: 'matches',
  '~': 'matches',
};

/** Protocoles reconnus comme filtre « nu ». */
export const PCAP_PROTOCOLS = [
  'frame',
  'eth',
  'arp',
  'ip',
  'ipv6',
  'tcp',
  'udp',
  'icmp',
  'dns',
  'http',
  'tls',
  'data',
] as const;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(') {
      out.push({ k: 'lp', v: c });
      i++;
      continue;
    }
    if (c === ')') {
      out.push({ k: 'rp', v: c });
      i++;
      continue;
    }
    if (c === '{' || c === '}') {
      out.push({ k: c === '{' ? 'lb' : 'rb', v: c });
      i++;
      continue;
    }
    if (c === ',') {
      i++; // séparateur facultatif dans un ensemble
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '&&') {
      out.push({ k: 'and', v: two });
      i += 2;
      continue;
    }
    if (two === '||') {
      out.push({ k: 'or', v: two });
      i += 2;
      continue;
    }
    if (['==', '!=', '>=', '<='].includes(two)) {
      out.push({ k: 'op', v: two });
      i += 2;
      continue;
    }
    if (c === '!') {
      out.push({ k: 'not', v: c });
      i++;
      continue;
    }
    if (c === '>' || c === '<' || c === '~') {
      out.push({ k: 'op', v: c });
      i++;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < src.length) {
          s += src[j + 1];
          j += 2;
        } else {
          s += src[j];
          j++;
        }
      }
      if (j >= src.length) throw new FilterError('Guillemet non fermé.');
      out.push({ k: 'str', v: s });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < src.length && /[\w.:/\-*]/.test(src[j]!)) j++;
    if (j === i) throw new FilterError(`Caractère inattendu « ${c} ».`);
    const word = src.slice(i, j);
    const lower = word.toLowerCase();
    if (lower === 'and') out.push({ k: 'and', v: word });
    else if (lower === 'or') out.push({ k: 'or', v: word });
    else if (lower === 'not') out.push({ k: 'not', v: word });
    else if (lower in OP_ALIASES && out.length > 0 && out.at(-1)!.k === 'word')
      out.push({ k: 'op', v: lower });
    else out.push({ k: 'word', v: word });
    i = j;
  }
  return out;
}

const FIELD_RE = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;

export function parseFilter(src: string): Node | null {
  if (src.length > 500) throw new FilterError('Filtre trop long.');
  const toks = tokenize(src);
  if (toks.length === 0) return null;
  let pos = 0;
  const peek = () => toks[pos];

  const parseOr = (): Node => {
    let left = parseAnd();
    while (peek()?.k === 'or') {
      pos++;
      left = { type: 'or', left, right: parseAnd() };
    }
    return left;
  };
  const parseAnd = (): Node => {
    let left = parseNot();
    while (peek()?.k === 'and') {
      pos++;
      left = { type: 'and', left, right: parseNot() };
    }
    return left;
  };
  const parseNot = (): Node => {
    if (peek()?.k === 'not') {
      pos++;
      return { type: 'not', expr: parseNot() };
    }
    return parsePrimary();
  };
  const parsePrimary = (): Node => {
    const t = peek();
    if (!t) throw new FilterError('Filtre incomplet.');
    if (t.k === 'lp') {
      pos++;
      const inner = parseOr();
      if (peek()?.k !== 'rp') throw new FilterError('Parenthèse fermante manquante.');
      pos++;
      return inner;
    }
    if (t.k !== 'word')
      throw new FilterError(`« ${t.v} » inattendu : un nom de champ ou de protocole est attendu.`);
    const field = t.v.toLowerCase();
    if (!FIELD_RE.test(field)) throw new FilterError(`Nom de champ invalide « ${t.v} ».`);
    if (!KNOWN_NAMES.has(field))
      throw new FilterError(`Champ ou protocole inconnu « ${t.v} » (voir la liste des champs).`);
    pos++;
    // Appartenance à un ensemble : tcp.port in {80 443}
    if (peek()?.k === 'word' && peek()!.v.toLowerCase() === 'in' && toks[pos + 1]?.k === 'lb') {
      pos += 2;
      const values: Node[] = [];
      while (peek() && peek()!.k !== 'rb') {
        const v = peek()!;
        if (v.k !== 'word' && v.k !== 'str')
          throw new FilterError(`Valeur inattendue « ${v.v} » dans l'ensemble.`);
        values.push({ type: 'cmp', field, op: '==', value: v.v, quoted: v.k === 'str' });
        pos++;
      }
      if (peek()?.k !== 'rb') throw new FilterError('Accolade fermante manquante.');
      pos++;
      if (values.length === 0) throw new FilterError('Ensemble vide.');
      return values.reduce((left, right) => ({ type: 'or', left, right }));
    }
    const opTok = peek();
    if (opTok?.k !== 'op') return { type: 'exists', field };
    pos++;
    const op = OP_ALIASES[opTok.v] ?? (opTok.v as Op);
    const valTok = peek();
    if (!valTok || (valTok.k !== 'word' && valTok.k !== 'str'))
      throw new FilterError(`Valeur attendue après « ${field} ${opTok.v} ».`);
    pos++;
    if (op === 'matches') {
      if (valTok.v.length > 100)
        throw new FilterError('Expression régulière trop longue (100 caractères max).');
      try {
        new RegExp(valTok.v, 'i');
      } catch {
        throw new FilterError(`Expression régulière invalide « ${valTok.v} ».`);
      }
    }
    return { type: 'cmp', field, op, value: valTok.v, quoted: valTok.k === 'str' };
  };

  const node = parseOr();
  if (pos < toks.length) throw new FilterError(`« ${toks[pos]!.v} » inattendu.`);
  return node;
}

function ipToInt(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((x) => x > 255)) return null;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function compareOne(actual: FieldValue, op: Op, raw: string, quoted: boolean): boolean {
  if (op === 'contains') return String(actual).toLowerCase().includes(raw.toLowerCase());
  if (op === 'matches') return new RegExp(raw, 'i').test(String(actual));
  // Adresse IPv4 avec masque CIDR : ip.addr == 10.0.0.0/8
  if (!quoted && typeof actual === 'string' && raw.includes('/') && ipToInt(actual) !== null) {
    const [net = '', bitsRaw = ''] = raw.split('/');
    const netInt = ipToInt(net);
    const bits = Number(bitsRaw);
    if (netInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    const inNet = (ipToInt(actual)! & mask) >>> 0 === (netInt & mask) >>> 0;
    if (op === '==') return inNet;
    return false;
  }
  if (typeof actual === 'number') {
    const n = raw.startsWith('0x') ? Number.parseInt(raw, 16) : Number(raw);
    if (Number.isNaN(n)) return false;
    switch (op) {
      case '==':
        return actual === n;
      case '>':
        return actual > n;
      case '<':
        return actual < n;
      case '>=':
        return actual >= n;
      case '<=':
        return actual <= n;
      default:
        return false;
    }
  }
  const a = actual.toLowerCase();
  const b = raw.toLowerCase();
  switch (op) {
    case '==':
      return a === b;
    case '>':
      return a > b;
    case '<':
      return a < b;
    case '>=':
      return a >= b;
    case '<=':
      return a <= b;
    default:
      return false;
  }
}

export function evalFilter(node: Node | null, p: DecodedPacket): boolean {
  if (!node) return true;
  switch (node.type) {
    case 'and':
      return evalFilter(node.left, p) && evalFilter(node.right, p);
    case 'or':
      return evalFilter(node.left, p) || evalFilter(node.right, p);
    case 'not':
      return !evalFilter(node.expr, p);
    case 'exists':
      return p.protocols.has(node.field) || p.fields.has(node.field);
    case 'cmp': {
      const values = p.fields.get(node.field);
      if (node.op === '!=')
        return !(values ?? []).some((v) => compareOne(v, '==', node.value, node.quoted));
      if (!values) return false;
      return values.some((v) => compareOne(v, node.op, node.value, node.quoted));
    }
  }
}

/** Liste des noms de champs connus (aide à la saisie dans le cockpit). */
export const PCAP_FIELDS = [
  'frame.number',
  'frame.len',
  'eth.src',
  'eth.dst',
  'eth.addr',
  'eth.type',
  'arp.opcode',
  'arp.src.proto_ipv4',
  'arp.dst.proto_ipv4',
  'ip.src',
  'ip.dst',
  'ip.addr',
  'ip.ttl',
  'ip.proto',
  'ip.id',
  'ip.len',
  'ipv6.src',
  'ipv6.dst',
  'ipv6.addr',
  'tcp.srcport',
  'tcp.dstport',
  'tcp.port',
  'tcp.stream',
  'tcp.len',
  'tcp.seq_raw',
  'tcp.window_size',
  'tcp.flags.syn',
  'tcp.flags.ack',
  'tcp.flags.fin',
  'tcp.flags.reset',
  'tcp.flags.push',
  'udp.srcport',
  'udp.dstport',
  'udp.port',
  'udp.length',
  'icmp.type',
  'icmp.code',
  'dns.qry.name',
  'dns.qry.type',
  'dns.a',
  'dns.aaaa',
  'dns.cname',
  'dns.ptr',
  'dns.txt',
  'dns.flags.response',
  'dns.flags.rcode',
  'dns.id',
  'http.request',
  'http.response',
  'http.request.method',
  'http.request.uri',
  'http.host',
  'http.user_agent',
  'http.cookie',
  'http.response.code',
  'http.content_type',
  'http.content_disposition',
  'http.file_data',
  'tls.handshake.type',
  'tls.handshake.extensions_server_name',
];

const KNOWN_NAMES: ReadonlySet<string> = new Set<string>([...PCAP_PROTOCOLS, ...PCAP_FIELDS]);
