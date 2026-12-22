import { basename } from 'node:path';
import type { SiemEventView, SiemSearchResult, SiemSourceView, SiemValue } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { badRequest } from '../errors.ts';
import {
  applyCommands,
  flattenRecord,
  matchesExpr,
  parseSiemQuery,
  SiemQueryError,
  type SiemRecord,
} from '../emulators/siem-query.ts';
import { loadCached, resolveDataset, roomDatasets } from './datasets.ts';

/**
 * SIEM pédagogique : indexe en mémoire les journaux JSON Lines fournis par la room
 * (content/rooms/<slug>/siem/*.jsonl) et y exécute le langage de requête de siem-query.ts.
 * Lecture seule, aucune donnée réelle.
 */

interface IndexedEvent {
  id: number;
  ts: number;
  timestamp: string;
  source: string;
  record: SiemRecord;
  text: string;
}

interface IndexedSource {
  name: string;
  events: IndexedEvent[];
  fields: string[];
}

export function parseJsonl(buf: Buffer, name: string): IndexedSource {
  const events: IndexedEvent[] = [];
  const fields = new Set<string>();
  const lines = buf.toString('utf8').split(/\r?\n/);
  lines.forEach((line, i) => {
    if (line.trim() === '') return;
    let obj: unknown;
    try {
      obj = JSON.parse(line);
    } catch {
      throw new Error(`${name}:${i + 1} : JSON invalide`);
    }
    const record = flattenRecord(obj);
    const timestamp = String(record['@timestamp'] ?? '');
    const ts = Date.parse(timestamp);
    if (Number.isNaN(ts))
      throw new Error(`${name}:${i + 1} : champ @timestamp ISO 8601 manquant ou invalide`);
    for (const k of Object.keys(record)) fields.add(k);
    events.push({
      id: i + 1,
      ts,
      timestamp,
      source: name,
      record,
      text: Object.values(record)
        .map((v) => String(v ?? ''))
        .join(' ')
        .toLowerCase(),
    });
  });
  events.sort((a, b) => a.ts - b.ts || a.id - b.id);
  return { name, events, fields: [...fields].sort() };
}

function loadSources(ctx: AppContext, slug: string): IndexedSource[] {
  const { datasets } = roomDatasets(ctx, slug);
  return datasets.siem.map((rel) => {
    const name = basename(rel);
    const { path } = resolveDataset(ctx, slug, 'siem', name);
    return loadCached('siem', path, (buf) => parseJsonl(buf, name));
  });
}

export function listSiemSources(ctx: AppContext, slug: string): SiemSourceView[] {
  return loadSources(ctx, slug).map((s) => ({
    name: s.name,
    events: s.events.length,
    fields: s.fields,
    firstAt: s.events[0]?.timestamp ?? null,
    lastAt: s.events.at(-1)?.timestamp ?? null,
  }));
}

const NICE_BUCKETS = [
  1, 5, 10, 30, 60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400,
];

function histogram(events: IndexedEvent[]): {
  buckets: { start: string; count: number }[];
  bucketSeconds: number;
} {
  if (events.length === 0) return { buckets: [], bucketSeconds: 60 };
  let min = Infinity;
  let max = -Infinity;
  for (const e of events) {
    if (e.ts < min) min = e.ts;
    if (e.ts > max) max = e.ts;
  }
  const span = Math.max(1, (max - min) / 1000);
  const bucketSeconds = NICE_BUCKETS.find((b) => span / b <= 60) ?? 86400;
  const size = bucketSeconds * 1000;
  const start = Math.floor(min / size) * size;
  const n = Math.floor((max - start) / size) + 1;
  const counts = new Array<number>(n).fill(0);
  for (const e of events) counts[Math.floor((e.ts - start) / size)]!++;
  return {
    bucketSeconds,
    buckets: counts.map((count, i) => ({ start: new Date(start + i * size).toISOString(), count })),
  };
}

function fieldStats(events: IndexedEvent[], fields: string[]): SiemSearchResult['fieldStats'] {
  const sample = events.length > 5000 ? events.slice(-5000) : events;
  const stats: SiemSearchResult['fieldStats'] = [];
  for (const field of fields) {
    if (field === '@timestamp' || field === 'message') continue;
    const counts = new Map<string, number>();
    for (const e of sample) {
      const v = e.record[field];
      if (v === undefined || v === null || v === '') continue;
      const key = String(v);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (counts.size === 0) continue;
    stats.push({
      field,
      distinct: counts.size,
      top: [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([value, count]) => ({ value, count })),
    });
  }
  return stats;
}

export interface SiemSearchInput {
  query: string;
  source: string | null;
  from: string | null;
  to: string | null;
  limit: number;
}

export function searchSiem(
  ctx: AppContext,
  slug: string,
  input: SiemSearchInput,
): SiemSearchResult {
  const started = performance.now();
  const sources = loadSources(ctx, slug).filter(
    (s) => input.source === null || s.name === input.source,
  );
  if (input.source !== null && sources.length === 0)
    throw badRequest(`Source inconnue : ${input.source}`);

  let parsed;
  try {
    parsed = parseSiemQuery(input.query);
  } catch (err) {
    if (err instanceof SiemQueryError) throw badRequest(err.message);
    throw err;
  }
  const from = input.from ? Date.parse(input.from) : null;
  const to = input.to ? Date.parse(input.to) : null;
  if ((input.from && Number.isNaN(from)) || (input.to && Number.isNaN(to)))
    throw badRequest('Plage de dates invalide (ISO 8601 attendu).');

  const matched: IndexedEvent[] = [];
  for (const s of sources) {
    for (const e of s.events) {
      if (from !== null && e.ts < from) continue;
      if (to !== null && e.ts > to) continue;
      if (matchesExpr(e.record, parsed.filter, () => e.text)) matched.push(e);
    }
  }
  // Ordre par défaut d'un SIEM : du plus récent au plus ancien.
  matched.sort((a, b) => b.ts - a.ts || b.id - a.id);

  let result;
  try {
    result = applyCommands(matched, parsed.commands);
  } catch (err) {
    if (err instanceof SiemQueryError) throw badRequest(err.message);
    throw err;
  }
  const allFields = [...new Set(sources.flatMap((s) => s.fields))];
  const toView = (e: IndexedEvent): SiemEventView => ({
    id: e.id,
    timestamp: e.timestamp,
    source: e.source,
    fields: e.record as Record<string, SiemValue>,
  });
  const hist = histogram(matched);
  return {
    total: matched.length,
    events: result.items.slice(0, input.limit).map(toView),
    histogram: hist.buckets,
    bucketSeconds: hist.bucketSeconds,
    fieldStats: fieldStats(matched, allFields),
    table: result.table
      ? { columns: result.table.columns, rows: result.table.rows.slice(0, 1000) }
      : null,
    tookMs: Math.round(performance.now() - started),
  };
}
