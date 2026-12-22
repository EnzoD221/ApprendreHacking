'use client';

import type { EventView } from '@mjh/shared';
import { Markdown } from '@/components/Markdown';
import { Badge } from '@/components/ui';
import { formatDateTime } from '@/lib/format';

const KIND_LABELS: Record<string, string> = {
  waf_block: 'Blocage WAF',
  decoy_flag: 'Fausse piste',
  false_positive: 'Faux positif',
  dead_end: 'Impasse',
  scope_violation: 'Sortie de scope',
  unstable_service: 'Service instable',
  expired_credential: 'Identifiant expiré',
  pivot_required: 'Pivot nécessaire',
  guardrail_triggered: 'Garde-fou déclenché',
  data_leak: 'Fuite de données',
};

/** Journal « troubleshooting » : chaque obstacle rencontré, avec sa leçon. */
export function EventLog({ events }: { events: EventView[] }) {
  if (events.length === 0) return <p className="text-ink-2">Aucun obstacle pour l&apos;instant.</p>;
  return (
    <ul className="-mt-3 divide-y divide-line">
      {events.map((e) => (
        <li key={e.id} className="py-3">
          <div className="mb-1 flex items-center gap-2">
            <Badge tone={e.severity === 'critical' ? 'danger' : e.severity === 'warn' ? 'warn' : 'info'}>
              {KIND_LABELS[e.kind] ?? e.kind}
            </Badge>
            {e.resolved && <Badge tone="ok">compris</Badge>}
            <span className="ml-auto font-mono text-xs text-ink-3">{formatDateTime(e.createdAt)}</span>
          </div>
          {e.lessonMd && <Markdown>{e.lessonMd}</Markdown>}
        </li>
      ))}
    </ul>
  );
}
