'use client';

import { useState } from 'react';
import type { ProxyResponseView } from '@mjh/shared';
import { Badge } from '@/components/ui';

export function statusTone(status: number): 'ok' | 'warn' | 'danger' | 'info' | 'neutral' {
  if (status === 0) return 'danger';
  if (status < 300) return 'ok';
  if (status < 400) return 'info';
  if (status < 500) return 'warn';
  return 'danger';
}

function prettyBody(res: ProxyResponseView): string {
  const ct = res.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '';
  if (ct.includes('json')) {
    try {
      return JSON.stringify(JSON.parse(res.body), null, 2);
    } catch {
      return res.body;
    }
  }
  return res.body;
}

/** Réponse HTTP brute : ligne de statut, en-têtes, corps (brut ou JSON indenté). */
export function ResponseView({
  res,
  label = 'Réponse',
}: {
  res: ProxyResponseView;
  label?: string;
}) {
  const [pretty, setPretty] = useState(true);
  return (
    <section
      aria-label={label}
      className="flex min-h-0 flex-col rounded-md bg-well"
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-1 text-xs">
        <Badge tone={statusTone(res.status)}>
          {res.status === 0 ? '—' : res.status} {res.statusText}
        </Badge>
        <span className="text-ink-3">
          {res.length} o · {res.durationMs} ms
        </span>
        <label className="ml-auto flex items-center gap-1 text-ink-3">
          <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} />{' '}
          JSON indenté
        </label>
      </header>
      <pre
        data-testid="proxy-response"
        className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all p-2 font-mono text-xs"
      >
        <span className="text-ink-2">
          HTTP/1.1 {res.status} {res.statusText}
        </span>
        {'\n'}
        {res.headers.map(([k, v], i) => (
          <span key={i}>
            <span className="text-ink-2">{k}:</span> {v}
            {'\n'}
          </span>
        ))}
        {'\n'}
        {pretty ? prettyBody(res) : res.body}
      </pre>
    </section>
  );
}
