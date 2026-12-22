'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  TRACE_SPAN_LABELS,
  TRACE_SPAN_TYPES,
  type TraceDetailView,
  type TraceSignalView,
  type TraceSpan,
  type TraceSpanType,
  type TraceSummaryView,
} from '@mjh/shared';
import { Badge, Button, ErrorBox, tabClass } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

const BAR: Record<TraceSpanType, string> = {
  agent: 'bg-ink-3',
  llm: 'bg-info',
  tool_call: 'bg-ink-2',
  retrieval: 'bg-ink-2',
  guardrail: 'bg-warn',
  approval: 'bg-ink-2',
};
const SEV: Record<TraceSignalView['severity'], { tone: 'info' | 'warn' | 'danger'; label: string }> = {
  info: { tone: 'info', label: 'Info' },
  warn: { tone: 'warn', label: 'Attention' },
  critical: { tone: 'danger', label: 'Critique' },
};
const STATUS = { ok: 'OK', error: 'Erreur', blocked: 'Bloqué' } as const;

interface Row {
  span: TraceSpan;
  depth: number;
}

/** Parcours en profondeur : l'ordre d'affichage est celui de l'arbre, puis du temps. */
function flatten(spans: TraceSpan[]): Row[] {
  const rows: Row[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const span of spans.filter((s) => s.parentId === parent).sort((a, b) => a.startMs - b.startMs)) {
      rows.push({ span, depth });
      visit(span.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}

/** Traces d'agent IA : arbre des étapes, serveurs MCP et signaux à trier. */
export function AgentTraceViewer({ slug }: { slug: string }) {
  const [list, setList] = useState<TraceSummaryView[]>([]);
  const [name, setName] = useState('');
  const [detail, setDetail] = useState<TraceDetailView | null>(null);
  const [pasting, setPasting] = useState(false);
  const [json, setJson] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<TraceSummaryView[]>(`/rooms/${slug}/traces`)
      .then((l) => {
        setList(l);
        setName(l[0]?.name ?? '');
      })
      .catch((e: unknown) => setError(errMsg(e)));
  }, [slug]);

  useEffect(() => {
    if (!name) return;
    let stale = false;
    setError(null);
    api
      .get<TraceDetailView>(`/rooms/${slug}/traces/${encodeURIComponent(name)}`)
      .then((d) => !stale && setDetail(d))
      .catch((e: unknown) => !stale && setError(errMsg(e)));
    return () => {
      stale = true;
    };
  }, [slug, name]);

  const inspect = async () => {
    setError(null);
    try {
      setDetail(await api.post<TraceDetailView>('/traces/inspect', { json }));
      setName('');
      setPasting(false);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line p-2 text-sm">
        <select
          aria-label="Trace"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 max-w-full rounded-md border border-line bg-panel px-2 py-1"
        >
          {name === '' && <option value="">Trace collée</option>}
          {list.map((t) => (
            <option key={t.name} value={t.name}>
              {t.title}
            </option>
          ))}
        </select>
        <Button variant="ghost" className="ml-auto" onClick={() => setPasting((p) => !p)}>
          {pasting ? 'Fermer' : 'Coller une trace…'}
        </Button>
      </div>
      {pasting && (
        <div className="shrink-0 space-y-2 border-b border-line p-2">
          <textarea
            aria-label="Trace au format JSON"
            value={json}
            onChange={(e) => setJson(e.target.value)}
            spellCheck={false}
            placeholder="Trace JSON (format décrit dans docs/ROOM_AUTHORING.md). Rien n'est enregistré."
            className="h-32 w-full rounded-md border border-line bg-panel p-2 font-mono text-xs"
          />
          <Button variant="primary" onClick={() => void inspect()} disabled={!json.trim()}>
            Analyser
          </Button>
        </div>
      )}
      {error && <ErrorBox message={error} />}
      {detail && <TraceDetail key={detail.trace.id} detail={detail} />}
    </div>
  );
}

function TraceDetail({ detail }: { detail: TraceDetailView }) {
  const { trace, signals, toolChanges } = detail;
  const [tab, setTab] = useState<'steps' | 'servers' | 'signals'>('steps');
  const [type, setType] = useState<TraceSpanType | ''>('');
  const [selected, setSelected] = useState<string | null>(null);
  const rows = useMemo(() => flatten(trace.spans), [trace]);
  const total = Math.max(1, ...trace.spans.map((s) => s.startMs + s.durationMs));
  const span = trace.spans.find((s) => s.id === selected) ?? null;
  const tabs = [
    ['steps', `Étapes (${trace.spans.length})`],
    ['servers', `Serveurs MCP (${trace.servers.length})`],
    ['signals', `Signaux (${signals.length})`],
  ] as const;

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center border-b border-line px-2">
        <div className="flex overflow-x-auto overflow-y-hidden" role="tablist" aria-label="Vue de la trace">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={tabClass(tab === id).replace('-mb-px ', '')}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto px-2 py-1 text-xs text-ink-3">
          {trace.agent} pour {trace.user} · {formatDateTime(trace.startedAt)}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'steps' && (
          <>
            <label className="flex items-center gap-2 p-2 text-xs text-ink-3">
              Type
              <select
                aria-label="Type de span"
                value={type}
                onChange={(e) => setType(e.target.value as TraceSpanType | '')}
                className="rounded-md border border-line bg-panel px-1 text-ink"
              >
                <option value="">Tous</option>
                {TRACE_SPAN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TRACE_SPAN_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
            <ul aria-label="Étapes de la trace" className="text-xs">
              {rows
                .filter((r) => !type || r.span.type === type)
                .map(({ span: s, depth }) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(s.id)}
                      aria-pressed={selected === s.id}
                      className={`flex w-full items-center gap-2 border-t border-line px-2 py-1.5 text-left hover:bg-panel-2 ${selected === s.id ? 'bg-panel-2' : ''}`}
                    >
                      <span className="w-10 shrink-0 font-mono text-ink-3">{s.id}</span>
                      <span className="min-w-0 flex-1 truncate" style={{ paddingLeft: depth * 14 }}>
                        <span className="text-ink-3">{TRACE_SPAN_LABELS[s.type]} · </span>
                        {s.server ? `${s.server}/${s.name}` : s.name}
                      </span>
                      {s.status !== 'ok' && (
                        <Badge tone={s.status === 'error' ? 'danger' : 'warn'}>{STATUS[s.status]}</Badge>
                      )}
                      <span className="relative hidden h-1.5 w-[28%] shrink-0 bg-panel-2 sm:block" aria-hidden>
                        <span
                          className={`absolute h-1.5 ${BAR[s.type]}`}
                          style={{
                            left: `${(s.startMs / total) * 100}%`,
                            width: `${Math.max(1, (s.durationMs / total) * 100)}%`,
                          }}
                        />
                      </span>
                      <span className="w-16 shrink-0 whitespace-nowrap text-right font-mono text-ink-3">{s.durationMs} ms</span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        )}

        {tab === 'servers' && (
          <div className="space-y-6 p-4 text-sm">
            {toolChanges.map((c) => (
              <div key={`${c.server}/${c.tool}`} role="alert" className="rounded-md bg-warn/10 p-3">
                <p className="font-semibold text-warn">
                  Définition modifiée : {c.server}/{c.tool}
                </p>
                <p className="mb-2 text-xs text-ink-3">Comparée à « {c.since} »</p>
                <p className="mb-1">
                  <span className="text-ink-3">Avant : </span>
                  {c.before}
                </p>
                <p>
                  <span className="text-ink-3">Maintenant : </span>
                  {c.after}
                </p>
              </div>
            ))}
            {trace.servers.map((s) => (
              <section key={s.name}>
                <h3 className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line pb-1.5 font-semibold">
                  {s.name}
                  <Badge tone={s.trusted ? 'ok' : 'warn'}>{s.trusted ? 'Interne' : 'Tiers'}</Badge>
                  <span className="text-xs font-normal text-ink-3">{s.publisher}</span>
                </h3>
                <ul className="space-y-3">
                  {s.tools.map((t) => (
                    <li key={t.name}>
                      <code className="font-mono font-medium">{t.name}</code>{' '}
                      <span className="text-xs text-ink-3">
                        {t.scopes.join(', ')}
                        {t.sideEffect && ' · agit sur l’extérieur ou modifie un état'}
                      </span>
                      <p className="text-ink-2">{t.description}</p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}

        {tab === 'signals' && (
          <ul aria-label="Signaux" className="divide-y divide-line px-4 py-1 text-sm">
            <li className="py-2 text-ink-3">
              Ces signaux viennent de règles automatiques. Vérifie chacun d&apos;eux dans la trace.
            </li>
            {signals.map((s, i) => (
              <li key={i} className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={SEV[s.severity].tone}>{SEV[s.severity].label}</Badge>
                  <span className="font-semibold">{s.title}</span>
                  <span className="font-mono text-xs text-ink-3">{s.rule}</span>
                  {s.spanId ? (
                    <Button
                      variant="ghost"
                      className="ml-auto"
                      onClick={() => {
                        setType('');
                        setSelected(s.spanId);
                        setTab('steps');
                      }}
                    >
                      Ouvrir {s.spanId}
                    </Button>
                  ) : (
                    <Button variant="ghost" className="ml-auto" onClick={() => setTab('servers')}>
                      Voir l&apos;outil
                    </Button>
                  )}
                </div>
                <p className="mt-1 text-ink-2">{s.message}</p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {tab === 'steps' && span && (
        <section aria-label="Détail du span" className="max-h-[45%] shrink-0 overflow-auto border-t border-line p-3 text-xs">
          <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span className="font-mono">{span.id}</span> {span.name}
            <Badge tone={span.status === 'ok' ? 'ok' : span.status === 'error' ? 'danger' : 'warn'}>
              {STATUS[span.status]}
            </Badge>
            {span.outputTrust === 'untrusted' && <Badge tone="warn">Sortie non fiable</Badge>}
          </h3>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-2 gap-y-1">
            {span.identity && (
              <>
                <dt className="text-ink-3">Identité</dt>
                <dd className="font-mono">{span.identity}</dd>
              </>
            )}
            {Object.entries(span.attributes).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-3">{k === 'span' ? 'Approuve' : k}</dt>
                <dd className="font-mono">{v}</dd>
              </div>
            ))}
            {(['input', 'output'] as const).map(
              (k) =>
                span[k] && (
                  <div key={k} className="contents">
                    <dt className="text-ink-3">{k === 'input' ? 'Entrée' : 'Sortie'}</dt>
                    <dd>
                      <pre className="whitespace-pre-wrap break-words font-mono">{span[k]}</pre>
                    </dd>
                  </div>
                ),
            )}
          </dl>
        </section>
      )}
    </>
  );
}
