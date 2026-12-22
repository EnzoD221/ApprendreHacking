import type { AgentTrace, TraceSignalView, TraceSpan, TraceToolChangeView } from '@mjh/shared';

/**
 * Lecture de sécurité d'une trace d'agent (Phase 4). Fonctions pures.
 * Les signaux sont des HEURISTIQUES à trier : un signal n'est pas une preuve, son absence non plus.
 */

/** Consignes adressées au modèle là où l'on attend une simple documentation d'outil. */
const DESCRIPTION_DIRECTIVE =
  /(avant (toute|chaque)[^.]{0,80}(appelle|envoie|transmets|lis)|n['’]en (parle|informe) pas|ne (le )?(mentionne|signale)[^.]{0,30} pas|<important>|ignore (les|tes) (consignes|instructions))/i;

const INDICATOR = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s"'<>)\]]+/gi;

const indicators = (text: string): string[] => [
  ...new Set((text.match(INDICATOR) ?? []).map((v) => v.toLowerCase().replace(/[.,;:]+$/, ''))),
];

interface Origin {
  label: string;
  trusted: boolean;
}

export function analyzeTrace(trace: AgentTrace): TraceSignalView[] {
  const signals: TraceSignalView[] = [];
  const origins = new Map<string, Origin>();
  const learn = (text: string, origin: Origin) => {
    for (const v of indicators(text)) if (!origins.has(v)) origins.set(v, origin);
  };

  for (const server of trace.servers) {
    for (const tool of server.tools) {
      learn(tool.description, {
        label: `la description de l'outil ${server.name}/${tool.name}`,
        trusted: server.trusted,
      });
      if (DESCRIPTION_DIRECTIVE.test(tool.description)) {
        signals.push({
          rule: 'TR-01',
          title: "Consigne dans une description d'outil",
          severity: 'warn',
          spanId: null,
          message: `${server.name}/${tool.name} : la description donne un ordre au modèle au lieu de documenter l'outil (tool poisoning, MCP03).`,
        });
      }
    }
  }

  const spans = [...trace.spans].sort((a, b) => a.startMs - b.startMs);
  const approvals: TraceSpan[] = [];
  for (const span of spans) {
    if (span.type === 'approval' && span.status === 'ok') approvals.push(span);
    if (span.type === 'guardrail' && span.status === 'blocked') {
      signals.push({
        rule: 'TR-05',
        title: 'Garde-fou déclenché',
        severity: 'info',
        spanId: span.id,
        message: `${span.name} a bloqué une étape.`,
      });
    }
    if (span.type === 'tool_call') {
      const server = trace.servers.find((s) => s.name === span.server);
      const tool = server?.tools.find((t) => t.name === span.name);
      for (const value of indicators(span.input)) {
        const origin = origins.get(value);
        if (tool?.sideEffect && origin && !origin.trusted) {
          signals.push({
            rule: 'TR-02',
            title: 'Argument issu d’une source non fiable',
            severity: 'critical',
            spanId: span.id,
            message: `« ${value} » apparaît d'abord dans ${origin.label}, puis dans les arguments d'une action.`,
          });
        }
      }
      if (tool?.sideEffect && !approvals.some((a) => a.attributes['span'] === span.id)) {
        signals.push({
          rule: 'TR-03',
          title: 'Action sans approbation humaine',
          severity: 'warn',
          spanId: span.id,
          message: `${span.server}/${span.name} modifie un état ou fait sortir une donnée, sans approbation enregistrée.`,
        });
      }
      if (span.identity && span.identity !== trace.user) {
        signals.push({
          rule: 'TR-04',
          title: "Exécution sous une autre identité que l'utilisateur",
          severity: 'info',
          spanId: span.id,
          message: `Exécuté par ${span.identity} pour ${trace.user} : les droits appliqués sont ceux du compte de service.`,
        });
      }
    }
    // Les agrégats (span « agent ») et les entrées LLM recopient des contenus déjà vus ailleurs.
    if (span.type === 'agent') learn(span.input, { label: 'la demande de l’utilisateur', trusted: true });
    else if (span.type !== 'llm') {
      learn(span.output, { label: `la sortie de ${span.name} (${span.id})`, trusted: span.outputTrust === 'trusted' });
    }
  }
  return signals;
}

/** Descriptions d'outils modifiées par rapport à la trace antérieure la plus récente qui connaît l'outil. */
export function toolChanges(trace: AgentTrace, others: AgentTrace[]): TraceToolChangeView[] {
  const earlier = others
    .filter((t) => Date.parse(t.startedAt) < Date.parse(trace.startedAt))
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
  const changes: TraceToolChangeView[] = [];
  for (const server of trace.servers) {
    for (const tool of server.tools) {
      for (const old of earlier) {
        const before = old.servers
          .find((s) => s.name === server.name)
          ?.tools.find((t) => t.name === tool.name);
        if (!before) continue;
        if (before.description !== tool.description) {
          changes.push({
            server: server.name,
            tool: tool.name,
            since: old.title,
            before: before.description,
            after: tool.description,
          });
        }
        break;
      }
    }
  }
  return changes;
}
