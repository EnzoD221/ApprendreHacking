import { basename } from 'node:path';
import { agentTraceSchema, type AgentTrace, type TraceDetailView, type TraceSummaryView } from '@mjh/shared';
import type { AppContext } from '../context.ts';
import { analyzeTrace, toolChanges } from '../emulators/agent-trace.ts';
import { badRequest } from '../errors.ts';
import { loadCached, resolveDataset, roomDatasets } from './datasets.ts';

function read(ctx: AppContext, slug: string, name: string): AgentTrace {
  const { path } = resolveDataset(ctx, slug, 'traces', name);
  return loadCached('traces', path, (buf) => agentTraceSchema.parse(JSON.parse(buf.toString('utf8'))));
}

const names = (ctx: AppContext, slug: string) => roomDatasets(ctx, slug).datasets.traces.map((p) => basename(p));

export function listTraces(ctx: AppContext, slug: string): TraceSummaryView[] {
  return names(ctx, slug).map((name) => {
    const t = read(ctx, slug, name);
    return {
      name,
      id: t.id,
      title: t.title,
      agent: t.agent,
      user: t.user,
      startedAt: t.startedAt,
      spans: t.spans.length,
      durationMs: Math.max(...t.spans.map((s) => s.startMs + s.durationMs)),
    };
  });
}

export function traceDetail(ctx: AppContext, slug: string, name: string): TraceDetailView {
  const trace = read(ctx, slug, name);
  const all = names(ctx, slug).map((n) => read(ctx, slug, n));
  return { trace, signals: analyzeTrace(trace), toolChanges: toolChanges(trace, all) };
}

/** Analyse d'une trace collée par l'apprenant (en mémoire, rien n'est enregistré). */
export function inspectTrace(json: string): TraceDetailView {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    throw badRequest(`JSON invalide : ${(err as Error).message}`);
  }
  const trace = agentTraceSchema.parse(data);
  return { trace, signals: analyzeTrace(trace), toolChanges: [] };
}
