import { z } from 'zod';

/**
 * Trace d'exécution d'un agent IA outillé (Phase 4), au format JSON.
 * Vocabulaire proche d'OpenTelemetry GenAI : une trace = un arbre de « spans » (agent, appels LLM,
 * outils MCP, garde-fous, approbations humaines). Fichiers : content/rooms/<slug>/traces/*.json.
 */

export const TRACE_SPAN_TYPES = [
  'agent',
  'llm',
  'tool_call',
  'retrieval',
  'guardrail',
  'approval',
] as const;
export type TraceSpanType = (typeof TRACE_SPAN_TYPES)[number];
export const TRACE_SPAN_LABELS: Record<TraceSpanType, string> = {
  agent: 'Agent',
  llm: 'Appel LLM',
  tool_call: 'Outil MCP',
  retrieval: 'Recherche',
  guardrail: 'Garde-fou',
  approval: 'Approbation',
};

const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/i, 'identifiant simple attendu (ex. s-04)');

export const traceToolSchema = z.object({
  name: id,
  description: z.string().max(4000),
  /** Permissions accordées à l'outil (ex. « docs:read »). */
  scopes: z.array(z.string().max(100)).max(20).default([]),
  /** L'outil modifie un état ou fait sortir une donnée (envoi, écriture, paiement). */
  sideEffect: z.boolean().default(false),
});

export const traceServerSchema = z.object({
  name: id,
  publisher: z.string().max(200).default(''),
  /** Serveur maintenu en interne (true) ou fourni par un tiers (false). */
  trusted: z.boolean(),
  tools: z.array(traceToolSchema).max(50),
});

export const traceSpanSchema = z.object({
  id,
  parentId: id.nullable().default(null),
  type: z.enum(TRACE_SPAN_TYPES),
  name: z.string().min(1).max(200),
  startMs: z.number().int().min(0),
  durationMs: z.number().int().min(0),
  status: z.enum(['ok', 'error', 'blocked']).default('ok'),
  /** Serveur MCP concerné (tool_call) : l'outil est identifié par « name ». */
  server: id.nullable().default(null),
  /** Identité sous laquelle l'action est exécutée. */
  identity: z.string().max(100).nullable().default(null),
  /** Origine de la sortie : un contenu externe est « untrusted ». */
  outputTrust: z.enum(['trusted', 'untrusted']).default('trusted'),
  input: z.string().max(20_000).default(''),
  output: z.string().max(20_000).default(''),
  attributes: z.record(z.string().max(100), z.string().max(1000)).default({}),
});
export type TraceSpan = z.infer<typeof traceSpanSchema>;

export const agentTraceSchema = z
  .object({
    id,
    title: z.string().min(1).max(200),
    agent: z.string().min(1).max(100),
    model: z.string().max(100).default(''),
    /** Utilisateur pour le compte duquel l'agent travaille. */
    user: z.string().min(1).max(100),
    startedAt: z.iso.datetime(),
    servers: z.array(traceServerSchema).max(20).default([]),
    spans: z.array(traceSpanSchema).min(1).max(500),
  })
  .superRefine((t, ctx) => {
    const parents = new Map<string, string | null>();
    for (const [i, s] of t.spans.entries()) {
      if (parents.has(s.id))
        ctx.addIssue({ code: 'custom', message: `span dupliqué « ${s.id} »`, path: ['spans', i] });
      parents.set(s.id, s.parentId);
    }
    for (const [i, s] of t.spans.entries()) {
      if (s.parentId !== null && !parents.has(s.parentId)) {
        ctx.addIssue({
          code: 'custom',
          message: `parent inconnu « ${s.parentId} »`,
          path: ['spans', i, 'parentId'],
        });
        continue;
      }
      // Un cycle empêcherait de construire l'arbre : on remonte au plus autant de fois qu'il y a de spans.
      let cur: string | null | undefined = s.parentId;
      let steps = 0;
      while (cur && steps <= t.spans.length) {
        cur = parents.get(cur);
        steps++;
      }
      if (steps > t.spans.length) {
        ctx.addIssue({
          code: 'custom',
          message: `cycle de parenté sur « ${s.id} »`,
          path: ['spans', i, 'parentId'],
        });
      }
    }
  });
export type AgentTrace = z.infer<typeof agentTraceSchema>;

export interface TraceSummaryView {
  name: string;
  id: string;
  title: string;
  agent: string;
  user: string;
  startedAt: string;
  spans: number;
  durationMs: number;
}

export interface TraceSignalView {
  rule: string;
  title: string;
  severity: 'info' | 'warn' | 'critical';
  /** Span concerné, ou null pour un signal porté par la définition d'un outil. */
  spanId: string | null;
  message: string;
}

export interface TraceToolChangeView {
  server: string;
  tool: string;
  /** Trace précédente servant de référence. */
  since: string;
  before: string;
  after: string;
}

export interface TraceDetailView {
  trace: AgentTrace;
  signals: TraceSignalView[];
  toolChanges: TraceToolChangeView[];
}

export const traceInspectBody = z.object({ json: z.string().min(2).max(200_000) });
