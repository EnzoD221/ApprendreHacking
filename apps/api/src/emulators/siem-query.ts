import type { SiemValue } from '@mjh/shared';

/**
 * Langage de requête du SIEM pédagogique (sous-ensemble inspiré de KQL / SPL) :
 *
 *   event.code:4625 AND source.ip:198.51.100.* NOT user.name:"svc-scan" | stats count by source.ip | sort -count | head 5
 *
 * Recherche : `champ:valeur` (jokers *), `champ:"valeur exacte"`, `champ>=N` (> < >= <=), `champ:*` (présent),
 * mots libres ou "phrases" (recherche plein texte), AND / OR / NOT (ou -terme), parenthèses ; AND implicite.
 * Commandes : `| stats count [, dc(champ)] [by c1, c2]`, `| where col op valeur`, `| sort [-]col`, `| head N`, `| table c1, c2`.
 */

export type SiemRecord = Record<string, SiemValue>;

export class SiemQueryError extends Error {}

type CompareOp = ':' | '>' | '>=' | '<' | '<=';

export type SiemExpr =
  | { type: 'and' | 'or'; left: SiemExpr; right: SiemExpr }
  | { type: 'not'; expr: SiemExpr }
  | { type: 'field'; field: string; op: CompareOp; value: string; quoted: boolean }
  | { type: 'text'; value: string }
  | { type: 'all' };

export type SiemCommand =
  | {
      type: 'stats';
      aggs: { fn: 'count' | 'dc'; field: string | null; as: string }[];
      by: string[];
    }
  | { type: 'where'; column: string; op: '=' | '!=' | '>' | '>=' | '<' | '<='; value: string }
  | { type: 'sort'; column: string; desc: boolean }
  | { type: 'head'; n: number }
  | { type: 'table'; columns: string[] };

export interface SiemQuery {
  filter: SiemExpr;
  commands: SiemCommand[];
}

/* ---------- Analyse lexicale ---------- */

type Token =
  | { t: 'lparen' | 'rparen' }
  | { t: 'word'; v: string; quoted: boolean }
  | { t: 'cmp'; field: string; op: CompareOp; v: string; quoted: boolean };

const FIELD_RE = /^[A-Za-z_@][\w.@-]*$/;

function readQuoted(src: string, start: number): { value: string; end: number } {
  let i = start + 1;
  let out = '';
  while (i < src.length && src[i] !== '"') {
    if (src[i] === '\\' && i + 1 < src.length) {
      out += src[i + 1];
      i += 2;
    } else {
      out += src[i];
      i++;
    }
  }
  if (i >= src.length) throw new SiemQueryError('Guillemet non fermé dans la requête.');
  return { value: out, end: i + 1 };
}

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(' || c === ')') {
      tokens.push({ t: c === '(' ? 'lparen' : 'rparen' });
      i++;
      continue;
    }
    if (c === '"') {
      const q = readQuoted(src, i);
      tokens.push({ t: 'word', v: q.value, quoted: true });
      i = q.end;
      continue;
    }
    // Mot ou comparaison champ:valeur
    let j = i;
    while (j < src.length && !/[\s()":<>]/.test(src[j]!)) j++;
    const head = src.slice(i, j);
    const opMatch = /^(:|>=|<=|>|<)/.exec(src.slice(j));
    if (opMatch && head !== '' && head !== '-') {
      const negated = head.startsWith('-');
      const field = negated ? head.slice(1) : head;
      if (!FIELD_RE.test(field)) throw new SiemQueryError(`Nom de champ invalide : « ${field} ».`);
      const op = opMatch[1] as CompareOp;
      let k = j + op.length;
      let value: string;
      let quoted = false;
      if (src[k] === '"') {
        const q = readQuoted(src, k);
        value = q.value;
        quoted = true;
        k = q.end;
      } else {
        let e = k;
        while (e < src.length && !/[\s()]/.test(src[e]!)) e++;
        value = src.slice(k, e);
        k = e;
      }
      if (value === '') throw new SiemQueryError(`Valeur manquante après « ${field}${op} ».`);
      if (negated) tokens.push({ t: 'word', v: 'NOT', quoted: false });
      tokens.push({ t: 'cmp', field, op, v: value, quoted });
      i = k;
      continue;
    }
    if (head === '') throw new SiemQueryError(`Caractère inattendu « ${c} ».`);
    if (head.startsWith('-') && head.length > 1) {
      tokens.push({ t: 'word', v: 'NOT', quoted: false });
      tokens.push({ t: 'word', v: head.slice(1), quoted: false });
    } else {
      tokens.push({ t: 'word', v: head, quoted: false });
    }
    i = j;
  }
  return tokens;
}

/* ---------- Analyse syntaxique (descente récursive) ---------- */

function isKeyword(tok: Token | undefined, kw: string): boolean {
  return tok?.t === 'word' && !tok.quoted && tok.v.toUpperCase() === kw;
}

function parseFilter(tokens: Token[]): SiemExpr {
  let pos = 0;
  const peek = () => tokens[pos];

  const parseOr = (): SiemExpr => {
    let left = parseAnd();
    while (isKeyword(peek(), 'OR')) {
      pos++;
      left = { type: 'or', left, right: parseAnd() };
    }
    return left;
  };
  const parseAnd = (): SiemExpr => {
    let left = parseNot();
    for (;;) {
      const tok = peek();
      if (!tok || tok.t === 'rparen' || isKeyword(tok, 'OR')) return left;
      if (isKeyword(tok, 'AND')) pos++;
      left = { type: 'and', left, right: parseNot() };
    }
  };
  const parseNot = (): SiemExpr => {
    if (isKeyword(peek(), 'NOT')) {
      pos++;
      return { type: 'not', expr: parseNot() };
    }
    return parseAtom();
  };
  const parseAtom = (): SiemExpr => {
    const tok = peek();
    if (!tok) throw new SiemQueryError('Expression incomplète.');
    pos++;
    if (tok.t === 'lparen') {
      const inner = parseOr();
      if (peek()?.t !== 'rparen') throw new SiemQueryError('Parenthèse fermante manquante.');
      pos++;
      return inner;
    }
    if (tok.t === 'rparen') throw new SiemQueryError('Parenthèse fermante inattendue.');
    if (tok.t !== 'word' && tok.t !== 'cmp') throw new SiemQueryError('Expression invalide.');
    if (tok.t === 'cmp')
      return { type: 'field', field: tok.field, op: tok.op, value: tok.v, quoted: tok.quoted };
    if (!tok.quoted && ['AND', 'OR'].includes(tok.v.toUpperCase())) {
      throw new SiemQueryError(`Opérateur « ${tok.v} » mal placé.`);
    }
    return { type: 'text', value: tok.v };
  };

  if (tokens.length === 0) return { type: 'all' };
  const expr = parseOr();
  if (pos < tokens.length)
    throw new SiemQueryError('Fin de requête inattendue (parenthèse en trop ?).');
  return expr;
}

const COLUMN_RE = /^[A-Za-z_@][\w.@()-]*$/;

function splitList(s: string): string[] {
  return s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

function parseCommand(src: string): SiemCommand {
  const trimmed = src.trim();
  const [name = '', ...restParts] = trimmed.split(/\s+/);
  const rest = trimmed.slice(name.length).trim();
  switch (name.toLowerCase()) {
    case 'stats': {
      const m = /^(.*?)(?:\s+by\s+(.+))?$/i.exec(rest);
      const aggsSrc = m?.[1]?.trim() || 'count';
      const by = m?.[2] ? splitList(m[2]) : [];
      const aggs = splitList(aggsSrc).map((a) => {
        if (/^count(\(\))?$/i.test(a)) return { fn: 'count' as const, field: null, as: 'count' };
        const dc = /^dc\(([\w.@-]+)\)$/i.exec(a);
        if (dc?.[1]) return { fn: 'dc' as const, field: dc[1], as: `dc(${dc[1]})` };
        throw new SiemQueryError(`Agrégat inconnu « ${a} » (count, dc(champ)).`);
      });
      for (const b of by)
        if (!FIELD_RE.test(b)) throw new SiemQueryError(`Champ « ${b} » invalide après by.`);
      return { type: 'stats', aggs, by };
    }
    case 'where': {
      const m = /^([\w.@()-]+)\s*(!=|>=|<=|=|>|<)\s*"?([^"]*)"?$/.exec(rest);
      if (!m?.[1] || !m[2]) throw new SiemQueryError('Syntaxe : | where colonne > valeur');
      return { type: 'where', column: m[1], op: m[2] as '=', value: m[3] ?? '' };
    }
    case 'sort': {
      const col = restParts[0] ?? '';
      const desc = col.startsWith('-');
      const column = desc ? col.slice(1) : col.replace(/^\+/, '');
      if (!COLUMN_RE.test(column)) throw new SiemQueryError('Syntaxe : | sort -colonne');
      return { type: 'sort', column, desc };
    }
    case 'head': {
      const n = Number(restParts[0] ?? '10');
      if (!Number.isInteger(n) || n < 1 || n > 10_000)
        throw new SiemQueryError('Syntaxe : | head 10');
      return { type: 'head', n };
    }
    case 'table': {
      const columns = splitList(rest);
      if (columns.length === 0) throw new SiemQueryError('Syntaxe : | table champ1, champ2');
      return { type: 'table', columns };
    }
    default:
      throw new SiemQueryError(`Commande inconnue « ${name} » (stats, where, sort, head, table).`);
  }
}

/** Découpe sur les « | » hors guillemets. */
function splitPipes(src: string): string[] {
  const parts: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '\\' && inQuote) {
      cur += c + (src[i + 1] ?? '');
      i++;
      continue;
    }
    if (c === '"') inQuote = !inQuote;
    if (c === '|' && !inQuote) {
      parts.push(cur);
      cur = '';
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

export function parseSiemQuery(src: string): SiemQuery {
  if (src.length > 2000) throw new SiemQueryError('Requête trop longue.');
  const [search = '', ...cmds] = splitPipes(src);
  return {
    filter: parseFilter(tokenize(search)),
    commands: cmds.map((c) => {
      if (c.trim() === '') throw new SiemQueryError('Commande vide après « | ».');
      return parseCommand(c);
    }),
  };
}

/* ---------- Évaluation ---------- */

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

const regexCache = new Map<string, RegExp>();
function cachedWildcard(pattern: string): RegExp {
  let re = regexCache.get(pattern);
  if (!re) {
    if (regexCache.size > 500) regexCache.clear();
    re = wildcardToRegex(pattern);
    regexCache.set(pattern, re);
  }
  return re;
}

function asNumber(v: SiemValue | undefined): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return null;
}

function matchField(record: SiemRecord, e: Extract<SiemExpr, { type: 'field' }>): boolean {
  const v = record[e.field];
  if (e.op === ':') {
    if (e.value === '*' && !e.quoted) return v !== undefined && v !== null && v !== '';
    if (v === undefined || v === null) return false;
    const s = String(v);
    if (!e.quoted && e.value.includes('*')) return cachedWildcard(e.value).test(s);
    return s.toLowerCase() === e.value.toLowerCase();
  }
  const n = asNumber(v);
  const target = Number(e.value);
  if (Number.isNaN(target)) {
    // Comparaison lexicographique (utile pour les dates ISO).
    if (v === undefined || v === null) return false;
    const s = String(v);
    return e.op === '>'
      ? s > e.value
      : e.op === '>='
        ? s >= e.value
        : e.op === '<'
          ? s < e.value
          : s <= e.value;
  }
  if (n === null) return false;
  return e.op === '>'
    ? n > target
    : e.op === '>='
      ? n >= target
      : e.op === '<'
        ? n < target
        : n <= target;
}

export function matchesExpr(record: SiemRecord, expr: SiemExpr, fullText: () => string): boolean {
  switch (expr.type) {
    case 'all':
      return true;
    case 'and':
      return matchesExpr(record, expr.left, fullText) && matchesExpr(record, expr.right, fullText);
    case 'or':
      return matchesExpr(record, expr.left, fullText) || matchesExpr(record, expr.right, fullText);
    case 'not':
      return !matchesExpr(record, expr.expr, fullText);
    case 'field':
      return matchField(record, expr);
    case 'text': {
      const needle = expr.value.toLowerCase();
      if (needle.includes('*')) return cachedWildcard(`*${needle}*`).test(fullText());
      return fullText().includes(needle);
    }
  }
}

export interface SiemTable {
  columns: string[];
  rows: SiemValue[][];
}

function compareValues(a: SiemValue | undefined, b: SiemValue | undefined): number {
  const na = asNumber(a ?? null);
  const nb = asNumber(b ?? null);
  if (na !== null && nb !== null) return na - nb;
  return String(a ?? '').localeCompare(String(b ?? ''));
}

/**
 * Applique les commandes au résultat filtré. Renvoie les enregistrements (éventuellement triés / tronqués)
 * et, si une commande tabulaire est présente, la table produite.
 */
export function applyCommands<T extends { record: SiemRecord }>(
  matched: T[],
  commands: SiemCommand[],
): { items: T[]; table: SiemTable | null } {
  let items = matched;
  let table = null as SiemTable | null;
  const tableRecords = (t: SiemTable): SiemRecord[] =>
    t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i] ?? null])));

  for (const cmd of commands) {
    const cur = table;
    if (cmd.type === 'stats') {
      const groups = new Map<string, { key: SiemValue[]; count: number; sets: Set<string>[] }>();
      const source: SiemRecord[] = cur ? tableRecords(cur) : items.map((i) => i.record);
      for (const rec of source) {
        const key = cmd.by.map((b) => rec[b] ?? null);
        if (cmd.by.length && key.every((k) => k === null)) continue;
        const id = JSON.stringify(key);
        let g = groups.get(id);
        if (!g) {
          g = { key, count: 0, sets: cmd.aggs.map(() => new Set<string>()) };
          groups.set(id, g);
        }
        g.count++;
        cmd.aggs.forEach((a, i) => {
          if (a.fn === 'dc' && a.field) {
            const v = rec[a.field];
            if (v !== undefined && v !== null) g.sets[i]!.add(String(v));
          }
        });
      }
      table = {
        columns: [...cmd.by, ...cmd.aggs.map((a) => a.as)],
        rows: [...groups.values()]
          .map((g) => [
            ...g.key,
            ...cmd.aggs.map((a, i) => (a.fn === 'count' ? g.count : g.sets[i]!.size)),
          ])
          // Par défaut : du plus fréquent au moins fréquent.
          .sort((a, b) => Number(b[cmd.by.length] ?? 0) - Number(a[cmd.by.length] ?? 0)),
      };
    } else if (cmd.type === 'table') {
      const src: SiemRecord[] = cur ? tableRecords(cur) : items.map((i) => i.record);
      table = {
        columns: cmd.columns,
        rows: src.map((rec) => cmd.columns.map((c) => rec[c] ?? null)),
      };
    } else if (cmd.type === 'where') {
      const test = (v: SiemValue | undefined): boolean => {
        const n = asNumber(v ?? null);
        const t = Number(cmd.value);
        if (cmd.op === '=' || cmd.op === '!=') {
          const eq = String(v ?? '').toLowerCase() === cmd.value.toLowerCase();
          return cmd.op === '=' ? eq : !eq;
        }
        if (n === null || Number.isNaN(t)) return false;
        return cmd.op === '>' ? n > t : cmd.op === '>=' ? n >= t : cmd.op === '<' ? n < t : n <= t;
      };
      if (cur) {
        const idx = cur.columns.indexOf(cmd.column);
        if (idx === -1) throw new SiemQueryError(`Colonne « ${cmd.column} » absente du tableau.`);
        table = { ...cur, rows: cur.rows.filter((r) => test(r[idx])) };
      } else {
        items = items.filter((i) => test(i.record[cmd.column]));
      }
    } else if (cmd.type === 'sort') {
      const dir = cmd.desc ? -1 : 1;
      if (cur) {
        const idx = cur.columns.indexOf(cmd.column);
        if (idx === -1) throw new SiemQueryError(`Colonne « ${cmd.column} » absente du tableau.`);
        table = { ...cur, rows: [...cur.rows].sort((a, b) => dir * compareValues(a[idx], b[idx])) };
      } else {
        items = [...items].sort(
          (a, b) => dir * compareValues(a.record[cmd.column], b.record[cmd.column]),
        );
      }
    } else if (cmd.type === 'head') {
      if (cur) table = { ...cur, rows: cur.rows.slice(0, cmd.n) };
      else items = items.slice(0, cmd.n);
    }
  }
  return { items, table };
}

/** Aplatit un objet JSON en chemins pointés : { user: { name: "x" } } → { "user.name": "x" }. */
export function flattenRecord(obj: unknown, prefix = '', out: SiemRecord = {}): SiemRecord {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) {
    if (prefix) {
      out[prefix] = Array.isArray(obj)
        ? obj.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ')
        : (obj as SiemValue);
    }
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    flattenRecord(v, prefix ? `${prefix}.${k}` : k, out);
  }
  return out;
}
